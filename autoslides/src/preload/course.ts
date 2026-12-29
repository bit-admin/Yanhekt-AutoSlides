import { invoke } from './invoke';
import type { DevApiRequest } from '@common/devApi';
import type { ElectronAPI, CourseListOptions, PersonalCourseListOptions } from './electronApi';

export const api: ElectronAPI['api'] = {
  devSend: (request: DevApiRequest) => invoke('api:devSend', request),
  getPersonalLiveList: (token: string, page?: number, pageSize?: number) =>
    invoke('api:getPersonalLiveList', token, page, pageSize),
  searchLiveList: (token: string, keyword: string, page?: number, pageSize?: number) =>
    invoke('api:searchLiveList', token, keyword, page, pageSize),
  getCourseList: (token: string, options: CourseListOptions) =>
    invoke('api:getCourseList', token, options),
  getPersonalCourseList: (token: string, options: PersonalCourseListOptions) =>
    invoke('api:getPersonalCourseList', token, options),
  getCourseNames: (courseId: string, token: string) =>
    invoke('api:getCourseNames', courseId, token),
  getLiveDetail: (liveId: string, token: string) =>
    invoke('api:getLiveDetail', liveId, token),
  getCourseDetail: (courseId: string, token: string) =>
    invoke('api:getCourseDetail', courseId, token),
  searchCourseIndex: (token: string, term: string, keyword: string, page?: number, pageSize?: number) =>
    invoke('api:searchCourseIndex', token, term, keyword, page, pageSize),
  getCourseIndexStatus: () => invoke('courseIndex:getStatus'),
  updateCourseIndex: () => invoke('courseIndex:update'),
  getCourseInfo: (courseId: string, token: string, term?: string | null) =>
    invoke('api:getCourseInfo', courseId, token, term ?? null),
  getVideoAssets: (videoId: string, token: string, courseId: string, term?: string | null) =>
    invoke('api:getVideoAssets', videoId, token, courseId, term ?? null),
  getSessionDownloadInfo: (sessionId: string, token: string) =>
    invoke('api:getSessionDownloadInfo', sessionId, token),
  getSessionProgress: (sessionId: string, token: string, courseId: string, term?: string | null) =>
    invoke('api:getSessionProgress', sessionId, token, courseId, term ?? null),
  reportSessionProgress: (sessionId: string, seconds: number, token: string) =>
    invoke('api:reportSessionProgress', sessionId, seconds, token),
  getAvailableSemesters: () => invoke('api:getAvailableSemesters'),
};

export const pins: ElectronAPI['pins'] = {
  sync: (owner) => invoke('pins:sync', owner),
  toggle: (owner, request) => invoke('pins:toggle', owner, request),
  remove: (owner, key) => invoke('pins:remove', owner, key),
  upgrade: (owner, request) => invoke('pins:upgrade', owner, request),
};

export const playlists: ElectronAPI['playlists'] = {
  create: (owner, name, courses) => invoke('playlists:create', owner, name, courses),
  rename: (owner, id, name) => invoke('playlists:rename', owner, id, name),
  addCourse: (owner, id, course) => invoke('playlists:addCourse', owner, id, course),
  removeCourse: (owner, id, key) => invoke('playlists:removeCourse', owner, id, key),
  moveCourse: (owner, id, key, index) => invoke('playlists:moveCourse', owner, id, key, index),
  remove: (owner, id) => invoke('playlists:remove', owner, id),
  fillDetails: (owner, id) => invoke('playlists:fillDetails', owner, id),
};

export const enrolled: ElectronAPI['enrolled'] = {
  refresh: (owner) => invoke('enrolled:refresh', owner),
};
