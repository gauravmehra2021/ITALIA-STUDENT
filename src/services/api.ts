import type {
  AiResponse,
  Announcement,
  AuthResponse,
  ClassSession,
  CourseCard,
  CourseOutline,
  LearnerSummary,
  Lesson,
  LessonResult,
  NotificationBulkResult,
  NotificationItem,
  PagedResult,
  User,
} from '../types';

// Live builds must never fall back to a local address (that breaks sign-in for every visitor).
export const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ||
  (import.meta.env.PROD ? 'https://api.sseuropa.com' : 'http://localhost:5080');

export const TOKEN_STORAGE_KEY = 'sseuropa_student_token';
export const USER_STORAGE_KEY = 'sseuropa_student_user';
const DEVICE_KEY = 'sseuropa_student_device';

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable (private mode) — keep the session in memory only */
  }
}

export const getStoredToken = () => safeGet(TOKEN_STORAGE_KEY);

export function getStoredUser(): User | null {
  const raw = safeGet(USER_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

export function setStoredAuth(token: string, user: User) {
  safeSet(TOKEN_STORAGE_KEY, token);
  safeSet(USER_STORAGE_KEY, JSON.stringify(user));
}

export function clearStoredAuth() {
  safeSet(TOKEN_STORAGE_KEY, null);
  safeSet(USER_STORAGE_KEY, null);
}

function deviceId(): string {
  let id = safeGet(DEVICE_KEY);
  if (!id) {
    id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `web-${Date.now()}`;
    safeSet(DEVICE_KEY, id);
  }
  return id;
}

const deviceName = () => `Student web · ${navigator.userAgent.slice(0, 60)}`;

/** Fired when the session expires so the app can return to the login page. */
export const SESSION_EXPIRED_EVENT = 'sseuropa:session-expired';

/** Messages for errors that happen before the server answers (set by the language provider). */
const messages = {
  network: 'Cannot reach the server. Check your internet connection and try again.',
};
export function setApiMessages(m: Partial<typeof messages>) {
  Object.assign(messages, m);
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch {
    throw new ApiError(messages.network, 0);
  }

  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const payload: unknown = isJson ? await res.json() : await res.text();

  if (!res.ok) {
    if (res.status === 401 && token) {
      clearStoredAuth();
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    const p = payload as { message?: string; title?: string; errors?: Record<string, string[]> } | string;
    let message = typeof p === 'string' ? p : p?.message || p?.title || '';
    if (typeof p === 'object' && p?.errors) {
      const first = Object.values(p.errors).flat()[0];
      if (first) message = first;
    }
    if (!message) message = res.status === 403 ? 'You don\'t have access to this.' : `Something went wrong (${res.status}).`;
    throw new ApiError(message, res.status);
  }

  if (payload && typeof payload === 'object' && 'success' in payload) return (payload as unknown as { data: T }).data;
  return payload as T;
}

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

const put = <T>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(body) });

// ── Auth ────────────────────────────────────────────────────────────────────

export const authApi = {
  login: (email: string, password: string) =>
    post<AuthResponse>('/api/auth/login', { email, password, deviceId: deviceId(), deviceName: deviceName() }),
  register: (payload: { email: string; password: string; firstName: string; lastName: string; preferredLanguage?: string; phoneNumber: string }) =>
    post<User>('/api/auth/register', { ...payload, preferredLanguage: payload.preferredLanguage ?? 'English' }),
  verifyOtp: (userId: string, code: string) =>
    post<AuthResponse>('/api/auth/verify-otp', { userId, code, deviceId: deviceId(), deviceName: deviceName() }),
  forgotPassword: (email: string) => post<{ challengeId: string; expiresAt: string }>('/api/auth/forgot-password', { email }),
  resetPassword: (payload: { challengeId: string; code: string; newPassword: string }) =>
    post<void>('/api/auth/reset-password', payload),
  changePassword: (currentPassword: string, newPassword: string) =>
    post<User>('/api/auth/change-password', { currentPassword, newPassword }),
  /** The student's own details; used for the mobile number (name stays as it is). */
  updateProfile: (firstName: string, lastName: string, phoneNumber: string | null) =>
    put<User>('/api/account/profile', { firstName, lastName, phoneNumber }),
  logout: () => post<void>('/api/auth/logout').finally(clearStoredAuth),
  /** Deletes the student's own account for good (after the password check) and signs it out everywhere. */
  deleteAccount: (password: string) => post<void>('/api/account/delete', { password }),
};

/** Legal pages on the public website. */
export const LEGAL_LINKS = {
  privacy: 'https://sseuropa.com/privacy-policy',
  terms: 'https://sseuropa.com/terms',
};

/** One-time message for the sign-in page (e.g. after the account was deleted). */
const NOTICE_KEY = 'sseuropa_student_notice';
export function setLoginNotice(message: string) {
  try { sessionStorage.setItem(NOTICE_KEY, message); } catch { /* private mode */ }
}
export function takeLoginNotice(): string | null {
  try {
    const m = sessionStorage.getItem(NOTICE_KEY);
    sessionStorage.removeItem(NOTICE_KEY);
    return m;
  } catch {
    return null;
  }
}

// ── Learning ────────────────────────────────────────────────────────────────

export const learnApi = {
  me: () => request<LearnerSummary>('/api/learn/me'),
  /** Saves the portal language on the profile: 'English' | 'Punjabi' | 'Hindi' | 'Urdu'. */
  setLanguage: (language: string) => put<string>('/api/learn/me/language', { language }),
  /** Punjabi / Hindi / Urdu translations of English content texts: { text: translation }. */
  translations: (language: string, texts: string[]) =>
    post<Record<string, string>>('/api/learn/translations', { language, texts }),
  courses: () => request<CourseCard[]>('/api/learn/courses'),
  course: (id: string) => request<CourseOutline>(`/api/learn/courses/${id}`),
  enroll: (id: string) => post<CourseOutline>(`/api/learn/courses/${id}/enroll`),
  lesson: (id: string) => request<Lesson>(`/api/learn/lessons/${id}`),
  /** A link to a syllabus PDF that works for a few minutes (only for students who may see its course). */
  documentLink: (url: string) => post<{ url: string; expiresAtUtc: string }>('/api/documents/link', { url }),
  complete: (id: string, scorePercent: number, correctAnswers: number, totalQuestions: number) =>
    post<LessonResult>(`/api/learn/lessons/${id}/complete`, { scorePercent, correctAnswers, totalQuestions }),
};

// ── Live classes, notifications, AI ─────────────────────────────────────────

/** A live class of one of my batches (days + time in Italy time). The link comes only while the class is open. */
export interface DailyClass {
  id: string;
  title: string;
  batchId: string;
  batchName: string;
  mentorName?: string | null;
  days: string[];
  startTime?: string | null;
  endTime?: string | null;
  meetingUrl?: string | null;
  nextStartUtc?: string | null;
  nextEndUtc?: string | null;
  isOpen: boolean;
}

export const dailyClassesApi = {
  mine: () => request<DailyClass[]>('/api/daily-classes/mine'),
};

export const classesApi = {
  list: () => request<ClassSession[]>('/api/classes'),
  meeting: (id: string) => request<ClassSession>(`/api/classes/${id}/meeting`),
  /** Removes a past class from this student's own list (others still see it). */
  hide: (id: string) => post<unknown>(`/api/classes/${id}/hide`),
};

export const notificationsApi = {
  /** Latest 50, newest first. */
  list: () => request<NotificationItem[]>('/api/notifications'),
  history: (page: number, pageSize = 20, unreadOnly = false) =>
    request<PagedResult<NotificationItem>>(`/api/notifications/history?page=${page}&pageSize=${pageSize}&unreadOnly=${unreadOnly}`),
  unreadCount: () => request<{ unreadCount: number }>('/api/notifications/unread-count'),
  markRead: (id: string) => post<NotificationBulkResult>(`/api/notifications/${id}/read`),
  markAllRead: () => post<NotificationBulkResult>('/api/notifications/read-all'),
  remove: (id: string) => request<NotificationBulkResult>(`/api/notifications/${id}`, { method: 'DELETE' }),
  removeRead: () => request<NotificationBulkResult>('/api/notifications/read', { method: 'DELETE' }),
  /** System pop-ups (Web Push) for this browser. */
  pushConfig: () => request<{ enabled: boolean; publicKey?: string | null }>('/api/notifications/push/config'),
  pushSubscribe: (body: { endpoint: string; keys: { p256dh: string; auth: string }; userAgent?: string }) =>
    post<void>('/api/notifications/push/subscribe', body),
  pushUnsubscribe: (endpoint: string) => post<void>('/api/notifications/push/unsubscribe', { endpoint }),
  /** Sends a test pop-up to every browser where this student turned pop-ups on. */
  pushTest: () => post<{ browsers: number; sent: number; failed: number; problems: string[] }>('/api/system/push-test'),
};

export const announcementsApi = {
  list: () => request<Announcement[]>('/api/announcements'),
};

export const aiApi = {
  ask: (mode: 'tutor' | 'translator' | 'conversation' | 'practice', prompt: string, sourceLanguage = 'English') =>
    post<AiResponse>('/api/ai', { mode, prompt, sourceLanguage, targetLanguage: 'Italian' }),
};
