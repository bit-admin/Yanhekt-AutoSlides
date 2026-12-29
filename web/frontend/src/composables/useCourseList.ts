import { ref, computed, watch, type Ref, type ComputedRef } from "vue";
import {
  getPersonalLiveList,
  type LiveStream,
  type CourseData,
} from "../lib/api";
import { appendNew, createListPager } from "../lib/listPager";
import { authStore } from "../stores/authStore";
import { openCourse } from "./courseSelection";
import { localeTag } from "../i18n";
import { fillPlaylistDetails, playlistById, playlistCards, playlistOverview, syncPlaylists } from "./coursePlaylists";
import { refreshEnrolledCourses, storedEnrolledCourses } from "./enrolledCourses";
import {
  getSubscribedCourse,
  subscribedRecordedCourses,
  syncSubscribedCoursesFromServer,
  REFRESH_MAX_AGE_MS,
} from "./subscribedCourses";

/** A visit to Subscriptions re-syncs at most this often. */
// Ported from the desktop app's features/course/useCourseList.ts with the
// Electron ApiClient/tokenManager swapped for the web data layer.

export interface Course {
  /**
   * Recorded: the course id. **Live: the BROADCAST id.** Use `courseId` when
   * you need the actual course.
   */
  id: string;
  /** The real course id; only set for live, where `id` is a broadcast id. */
  courseId?: string;
  /**
   * Live only: the session behind this broadcast, when the row carried it
   * (`GET /v1/live?id=` detail does; list rows do not). Naming resolves a
   * missing one through `liveSessionIds.ts`.
   */
  liveSessionId?: string;
  /**
   * The Chinese course name (`name_zh`). **Canonical** — the IndexedDB folder key,
   * slide metadata `source.courseTitle` and managed note titles all derive from
   * this. Never swap it for a localized string.
   */
  title: string;
  /**
   * The English course name (`name_en`), when Yanhekt supplied one. **Display
   * only** — render it through `courseDisplayTitle()`, never into a folder key.
   */
  titleEn?: string;
  instructor: string;
  time: string;
  status?: number;
  subtitle?: string;
  schedule_started_at?: string;
  schedule_ended_at?: string;
  participant_count?: number;
  session?: {
    course_id?: number | string;
    professor?: {
      name: string;
    };
    section_group_title?: string;
  };
  target?: string;
  target_vga?: string;
  professors?: string[];
  classrooms?: { name: string }[];
  school_year?: string;
  semester?: string;
  college_name?: string;
  /** Course cover URL from Yanhekt; resolve with resolveCourseCover(). */
  imageUrl?: string;
}

/** Non-empty trimmed string, else undefined (API often sends ""). */
const trimImageUrl = (value?: string | null): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

// Transform functions (shared by the course grid, Home page rows, and Search page)
export const transformLiveStreamToCourse = (stream: LiveStream): Course => {
  const startTime = new Date(stream.schedule_started_at).toLocaleTimeString(localeTag(), {
    hour: "2-digit",
    minute: "2-digit",
  });
  const endTime = new Date(stream.schedule_ended_at).toLocaleTimeString(localeTag(), {
    hour: "2-digit",
    minute: "2-digit",
  });

  return {
    // Runtime ids are numbers despite the declared string types — normalize
    // so route params and stash keys (always strings) compare reliably.
    id: String(stream.id || stream.live_id || ""),
    // Broadcast id above; the real course id rides alongside so slide folders
    // group by course while staying unique per broadcast.
    courseId: stream.session?.course_id != null ? String(stream.session.course_id) : undefined,
    liveSessionId: stream.session?.id != null ? String(stream.session.id) : undefined,
    title: stream.title || "Untitled",
    instructor: stream.session?.professor?.name || "Unknown",
    time: `${startTime} - ${endTime}`,
    status: stream.status,
    subtitle: stream.subtitle,
    schedule_started_at: stream.schedule_started_at,
    schedule_ended_at: stream.schedule_ended_at,
    participant_count: stream.participant_count,
    session: stream.session,
    target: stream.target,
    target_vga: stream.target_vga,
    imageUrl: trimImageUrl(stream.img || stream.course?.image_url),
  };
};

export const transformCourseDataToCourse = (courseData: CourseData): Course => {
  const professors = courseData.professors ? courseData.professors.join(", ") : "Unknown";

  const semesterText = courseData.semester === "1" ? "Fall" : "Spring";
  const timeInfo = `${courseData.school_year} ${semesterText}`;

  return {
    id: String(courseData.id),
    title: courseData.name_zh,
    titleEn: courseData.name_en,
    instructor: professors,
    time: timeInfo,
    professors: courseData.professors,
    classrooms: courseData.classrooms,
    school_year: courseData.school_year,
    semester: courseData.semester,
    college_name: courseData.college_name,
    participant_count: courseData.participant_count,
    imageUrl: trimImageUrl(courseData.image_url),
  };
};

// Status helpers (shared by every surface that renders live course cards)
export const getCourseStatusClass = (status?: number): string => {
  switch (status) {
    case 0:
      return "status-ended";
    case 1:
      return "status-live";
    case 2:
      return "status-upcoming";
    default:
      return "status-unknown";
  }
};

export const getCourseStatusText = (status: number | undefined, t: (key: string) => string): string => {
  switch (status) {
    case 0:
      return t("courses.status.ended");
    case 1:
      return t("courses.status.live");
    case 2:
      return t("courses.status.upcoming");
    default:
      return t("courses.status.unknown");
  }
};

export type CourseListMode = "live" | "recorded" | "subscriptions" | "playlists" | "playlist";

export interface UseCourseListOptions {
  mode: Ref<CourseListMode>;
  /** The playlist shown, in `playlist` mode. */
  playlistId?: Ref<string | undefined>;
  t: (key: string) => string;
}

export interface UseCourseListReturn {
  isLoading: Ref<boolean>;
  courses: Ref<Course[]>;
  errorMessage: Ref<string>;
  paginatedCourses: ComputedRef<Course[]>;
  fetchPersonalCourses: () => Promise<void>;
  loadMore: () => Promise<void>;
  selectCourse: (course: Course) => void;
  getStatusClass: (status?: number) => string;
  getStatusText: (status?: number) => string;
}

export function useCourseList(options: UseCourseListOptions): UseCourseListReturn {
  const { mode, t } = options;

  // Only the live list is paged; the other two load whole.
  const pager = createListPager();

  const isLoading = ref(false);
  const courses = ref<Course[]>([]);
  const errorMessage = ref("");

  const paginatedCourses = computed(() => courses.value);

  // Playlists show what is stored, as they are edited, synced and filled in.
  watch(
    () => {
      if (mode.value === "playlists") return playlistOverview();
      return mode.value === "playlist" ? playlistCards(options.playlistId?.value ?? "") : null;
    },
    (cards) => {
      if (cards) courses.value = cards;
    },
    { immediate: true },
  );

  const fetchPersonalCourses = async (resetPage = true) => {
    // Re-entrancy guard: infinite scroll and the activeNav watcher can both
    // land while a fetch is running, and two overlapping runs would append the
    // same page twice. loadMore has its own guard; this covers everyone else.
    if (isLoading.value) return;

    const token = authStore.token.value;
    if (!token) {
      errorMessage.value = "Please login first";
      return;
    }

    isLoading.value = true;
    errorMessage.value = "";

    if (resetPage) pager.reset();

    try {
      if (mode.value === "live") {
        const request = pager.next();
        const response = await getPersonalLiveList(token, request.page, request.pageSize);
        const transformed = response.data.map(transformLiveStreamToCourse);
        courses.value = appendNew(resetPage ? [] : courses.value, transformed);
        pager.loaded(request, response.current_page < response.last_page);
      } else if (mode.value === "subscriptions") {
        // The stored list (every term) at once, then after a sync if one was due.
        const shown = () =>
          subscribedRecordedCourses.value
            .map((c) => getSubscribedCourse(c.id))
            .filter((c): c is Course => !!c);
        courses.value = shown();
        const ok = await syncSubscribedCoursesFromServer({ maxAgeMs: REFRESH_MAX_AGE_MS });
        if (authStore.token.value !== token) return;
        courses.value = shown();
        if (!ok && !courses.value.length) throw new Error("Failed to fetch subscriptions");
      } else if (mode.value === "playlists") {
        const ok = await syncPlaylists({ maxAgeMs: REFRESH_MAX_AGE_MS });
        if (authStore.token.value !== token) return;
        if (!ok && !courses.value.length) throw new Error("Failed to fetch playlists");
      } else if (mode.value === "playlist") {
        const id = options.playlistId?.value ?? "";
        const ok = await syncPlaylists({ maxAgeMs: REFRESH_MAX_AGE_MS });
        if (authStore.token.value !== token) return;
        if (!ok && !playlistById(id)) throw new Error("Failed to fetch playlist");
        fillPlaylistDetails(id);
      } else {
        // Every term at once: the stored list first, then the refreshed one.
        const owner = authStore.userId.value;
        const stored = storedEnrolledCourses(owner);
        if (stored.length) courses.value = stored;
        const result = await refreshEnrolledCourses(token, owner);
        if (authStore.token.value !== token || mode.value !== "recorded") return;
        courses.value = result.courses;
        // Earlier terms from Yanhe 2.0 arrive after the grid is up.
        void result.later.then((later) => {
          if (authStore.token.value === token && mode.value === "recorded") courses.value = later;
        });
        if (!result.ok && !courses.value.length) throw new Error("Failed to fetch personal courses");
      }
    } catch (error: unknown) {
      console.error("Failed to fetch personal courses:", error);
      errorMessage.value = (error instanceof Error && error.message) || "Failed to fetch personal courses";
      // A later page that fails leaves the cards already shown.
      if (resetPage) {
        courses.value = [];
      } else {
        pager.failed();
      }
    } finally {
      isLoading.value = false;
    }
  };

  const loadMore = async () => {
    if (isLoading.value || !pager.canLoadMore()) return;
    await fetchPersonalCourses(false);
  };

  const getStatusClass = (status?: number): string => getCourseStatusClass(status);
  const getStatusText = (status?: number): string => getCourseStatusText(status, t);

  const selectCourse = (course: Course) => {
    // Subscriptions and playlists hold recorded courses.
    openCourse(mode.value === "live" ? "live" : "recorded", course);
  };

  return {
    isLoading,
    courses,
    errorMessage,
    paginatedCourses,
    fetchPersonalCourses,
    loadMore,
    selectCourse,
    getStatusClass,
    getStatusText,
  };
}
