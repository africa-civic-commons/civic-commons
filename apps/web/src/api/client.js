async function request(path, { method = "GET", body } = {}) {
  const token = await window.Clerk?.session?.getToken();
  const headers = body instanceof FormData ? {} : { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, {
    method,
    headers,
    body: body instanceof FormData ? body : body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.message;
    const err = new Error((Array.isArray(msg) ? msg.join(", ") : msg) || res.statusText);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** `?page=&q=` for the paged lists; empty values are left out. */
const paged = (params = {}) => `?${new URLSearchParams(Object.entries(params).filter(([, v]) => v))}`;

const entity = (name) => {
  const base = `/api/entities/${name}`;
  const qs = (q, extra) => new URLSearchParams({ q: JSON.stringify(q || {}), ...extra });
  return {
    filter: (q, { sort, limit, page } = {}) =>
      request(
        `${base}?${qs(q, { ...(sort && { sort }), ...(limit && { limit: String(limit) }), ...(page && { page: String(page) }) })}`,
      ),
    count: async (q) => (await request(`${base}?${qs(q, { count: "1" })}`)).count,
    get: (id) => request(`${base}/${id}`),
    create: (data) => request(base, { method: "POST", body: data }),
    bulkCreate: (rows) => request(base, { method: "POST", body: rows }),
    update: (id, data) => request(`${base}/${id}`, { method: "PATCH", body: data }),
    delete: (id) => request(`${base}/${id}`, { method: "DELETE" }),
  };
};

export const api = {
  entities: Object.fromEntries(
    ["Course", "Module", "Lesson", "Quiz", "QuizAttempt", "Enrollment", "Certificate", "CourseRating"].map(
      (n) => [n, entity(n)],
    ),
  ),
  me: () => request("/api/me"),
  updateMe: (data) => request("/api/me", { method: "PATCH", body: data }),
  deleteMe: () => request("/api/me", { method: "DELETE" }),
  // Own enrollments with each course's lesson_count.
  myLearning: () => request("/api/me/learning"),
  users: {
    list: (params) => request(`/api/users${paged(params)}`),
    setAccess: (id, access_level) => request(`/api/users/${id}`, { method: "PATCH", body: { access_level } }),
    setRole: (id, role) => request(`/api/users/${id}`, { method: "PATCH", body: { role } }),
  },
  adminCourses: {
    list: (params) => request(`/api/admin/courses${paged(params)}`),
    get: (id) => request(`/api/admin/courses/${id}`),
    create: (tree) => request("/api/admin/courses", { method: "POST", body: tree }),
    update: (id, tree) => request(`/api/admin/courses/${id}`, { method: "PUT", body: tree }),
    delete: (id) => request(`/api/admin/courses/${id}`, { method: "DELETE" }),
  },
  rateCourse: (courseId, { rating, review }) =>
    request(`/api/courses/${courseId}/rating`, { method: "POST", body: { rating, review } }),
  myRating: (courseId) => request(`/api/courses/${courseId}/rating`),
  enroll: (courseId) => request(`/api/courses/${courseId}/enroll`, { method: "POST" }),
  completeLesson: (lessonId) => request(`/api/lessons/${lessonId}/complete`, { method: "POST" }),
  startQuiz: (courseId) => request(`/api/courses/${courseId}/quiz/attempts`, { method: "POST" }),
  submitQuiz: (attemptId, answers) =>
    request(`/api/quiz-attempts/${attemptId}/submit`, { method: "POST", body: { answers } }),
  discussion: {
    list: (courseId, params) => request(`/api/courses/${courseId}/discussion${paged(params)}`),
    post: (courseId, body, parent_id) =>
      request(`/api/courses/${courseId}/discussion`, { method: "POST", body: { body, parent_id } }),
    report: (postId, reason) =>
      request(`/api/discussion/posts/${postId}/report`, { method: "POST", body: { reason } }),
    // `seen` is the post or report as shown: the decision covers that version of the text and those reports only.
    setHidden: (postId, hidden, seen) =>
      request(`/api/discussion/posts/${postId}`, {
        method: "PATCH",
        body: { hidden, edited_date: seen.edited_date, report_ids: seen.report_ids },
      }),
    edit: (postId, body) => request(`/api/discussion/posts/${postId}`, { method: "PATCH", body: { body } }),
    remove: (postId) => request(`/api/discussion/posts/${postId}`, { method: "DELETE" }),
    openReports: (params) => request(`/api/moderation/reports${paged(params)}`),
  },
  learners: {
    list: (courseId, params) => request(`/api/courses/${courseId}/learners${paged(params)}`),
    add: (courseId, email) =>
      request(`/api/courses/${courseId}/learners`, { method: "POST", body: { email } }),
    setBlocked: (courseId, enrollmentId, discussion_blocked) =>
      request(`/api/courses/${courseId}/learners/${enrollmentId}`, {
        method: "PATCH",
        body: { discussion_blocked },
      }),
    remove: (courseId, enrollmentId) =>
      request(`/api/courses/${courseId}/learners/${enrollmentId}`, { method: "DELETE" }),
  },
  sendContact: (data) => request("/api/contact", { method: "POST", body: data }),
  verifyCertificate: (code) => request(`/api/certificates/verify/${encodeURIComponent(code)}`),
  upload: (file) => {
    const body = new FormData();
    body.append("file", file);
    return request("/api/uploads", { method: "POST", body });
  },
};
