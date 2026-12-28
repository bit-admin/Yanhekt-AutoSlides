// Wire contract of POST /api/login/webvpn: the WebVPN edition's sign-in from the
// campus session the visitor already has inside WebVPN. The browser sends one
// single-use ticket made for Yanhekt, never the campus session itself.

/** A ticket as campus CAS writes it. */
export const CAS_TICKET_RE = /^ST-[\w.-]{8,253}$/;

export interface WebvpnLoginRequest {
  ticket: string;
}

/** 200 `ok`; 400 `bad_request`; 401 `ticket_refused`; 502 `unavailable`. */
export type WebvpnLoginResponse =
  | { status: "ok"; token: string }
  | { status: "failed"; reason: "bad_request" | "ticket_refused" | "unavailable" };
