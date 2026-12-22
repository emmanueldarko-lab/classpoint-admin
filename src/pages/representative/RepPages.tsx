import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen, CalendarDays, CheckCircle2, Clock3, Download, MapPin, Plus, Printer,
  RefreshCw, Settings as SettingsIcon, Users, XCircle,
} from "lucide-react";
import { api, apiDownload, ApiClientError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { countdown, formatDate, formatTime, statusBadge } from "../../lib/format";
import { Badge, EmptyState, ErrorBox, PageHeader, Spinner, StatCard } from "../../components/common/Ui";
import { useAttendanceRealtime } from "../../hooks/useAttendanceRealtime";

type Course = { id: string; courseCode: string; courseTitle: string; creditHours: number; department?: { name: string } };
type Overview = {
  role: string; totalCourses: number; enrolledStudents: number; todayLectures: number;
  activeSessions: number; presentToday: number; absentToday: number; averageAttendance: number;
  lectures: Array<{ scheduleId: string; course?: { courseCode: string; courseTitle: string } | null; startTime: string; endTime: string; cancelled: boolean }>;
};
type Lecture = {
  scheduleId: string; courseId: string; startTime: string; endTime: string; date: string; cancelled: boolean;
  course: { courseCode: string; courseTitle: string } | null; classroom: { id: string; name: string; building: string | null } | null;
};
type ActiveSession = {
  id: string; courseId: string; course: { courseCode: string; courseTitle: string };
  classroom: { name: string }; startTime: string; expiryTime: string;
  _count: { records: number };
};
type Classroom = { id: string; name: string; building: string | null; latitude: number; longitude: number; geofenceRadius: number };
type Schedule = { id: string; courseId: string; dayOfWeek: number; startTime: string; endTime: string; classroomId: string; effectiveStartDate: string; effectiveEndDate: string; status: string };
type ReportData = { columns: Array<{ key: string; label: string }>; rows: Array<Record<string, unknown>>; total: number; page: number; pageSize: number; dates: string[] };

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const GEO_OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 };
const geoError = (e: GeolocationPositionError) => e.code === e.PERMISSION_DENIED
  ? "Location permission is required to verify your classroom presence. Enable location access and try again."
  : "Your location could not be verified accurately. Please enable your device's location service and try again.";

function useCourses() {
  return useQuery({ queryKey: ["courses"], queryFn: () => api<Course[]>("/courses") });
}

export function RepDashboardPage() {
  const overview = useQuery({ queryKey: ["overview"], queryFn: () => api<Overview>("/admin/overview") });
  const { user } = useAuth();
  const data = overview.data;
  return (
    <>
      <PageHeader title={`${user?.role === "COURSE_REPRESENTATIVE" ? "Course representative" : "Administrator"} dashboard`} subtitle="Live operational view of attendance across your authorised courses."
        actions={<a className="btn-primary btn-sm" href="#/take-attendance"><MapPin size={16} /> Take Attendance</a>} />
      {overview.isLoading ? <Spinner /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Students" value={data?.enrolledStudents ?? 0} icon={<Users size={18} />} />
            <StatCard label="Active courses" value={data?.totalCourses ?? 0} icon={<BookOpen size={18} />} />
            <StatCard label="Today’s lectures" value={data?.todayLectures ?? 0} icon={<CalendarDays size={18} />} />
            <StatCard label="Active sessions" value={data?.activeSessions ?? 0} icon={<MapPin size={18} />} />
            <StatCard label="Present today" value={data?.presentToday ?? 0} icon={<CheckCircle2 size={18} />} />
            <StatCard label="Absent today" value={data?.absentToday ?? 0} icon={<XCircle size={18} />} />
            <StatCard label="Average attendance" value={`${data?.averageAttendance ?? 0}%`} icon={<Clock3 size={18} />} />
          </div>
          <section className="card-pad mt-6">
            <h2 className="section-title mb-4">Today’s schedule</h2>
            {!data?.lectures?.length ? <EmptyState title="No lectures scheduled today" /> : (
              <div className="space-y-2">
                {data.lectures.map((l) => (
                  <div key={l.scheduleId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-4 py-3">
                    <span className="font-medium">{l.course?.courseCode} — {l.course?.courseTitle}</span>
                    <span className="muted">{l.startTime} – {l.endTime}</span>
                    {l.cancelled ? <Badge value="CANCELLED" /> : <Badge value="ACTIVE">Scheduled</Badge>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

export function CoursesPage() {
  const { user } = useAuth();
  const courses = useCourses();
  const departments = useQuery({ queryKey: ["departments"], queryFn: () => api<Array<{ id: string; name: string; code: string }>>("/departments") });
  const semesters = useQuery({ queryKey: ["semesters"], queryFn: () => api<Array<{ id: string; name: string }>>("/semesters") });
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [form, setForm] = useState({ courseCode: "", courseTitle: "", departmentId: "", creditHours: "3", semesterId: "" });
  const canCreate = user?.role === "UNIVERSITY_ADMIN" || user?.role === "SUPER_ADMIN";

  const create = useMutation({
    mutationFn: () => api("/courses", { method: "POST", body: JSON.stringify({ ...form, creditHours: Number(form.creditHours) }) }),
    onSuccess: () => { queryClient.invalidateQueries(); setForm({ courseCode: "", courseTitle: "", departmentId: "", creditHours: "3", semesterId: "" }); setError(""); },
    onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not create course."),
  });

  return (
    <>
      <PageHeader title="Courses" subtitle="Course records visible within your assigned scope." />
      {canCreate && (
        <section className="card-pad mb-6">
          <h2 className="section-title mb-4">Add a course</h2>
          {error && <ErrorBox message={error} />}
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); create.mutate(); }} className="grid gap-3 md:grid-cols-3">
            <input className="input" placeholder="Course code" value={form.courseCode} onChange={(e) => setForm({ ...form, courseCode: e.target.value })} required />
            <input className="input md:col-span-2" placeholder="Course title" value={form.courseTitle} onChange={(e) => setForm({ ...form, courseTitle: e.target.value })} required />
            <select className="input" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} required>
              <option value="">Department</option>{departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select className="input" value={form.semesterId} onChange={(e) => setForm({ ...form, semesterId: e.target.value })}>
              <option value="">No semester</option>{semesters.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <input className="input" type="number" min="1" max="12" value={form.creditHours} onChange={(e) => setForm({ ...form, creditHours: e.target.value })} />
            <button className="btn-primary md:col-span-3 justify-self-start"><Plus size={16} /> Add course</button>
          </form>
        </section>
      )}
      {courses.isLoading ? <Spinner /> : !courses.data?.length ? <EmptyState title="No courses available" /> : (
        <div className="card overflow-hidden">
          <table className="w-full"><thead><tr><th className="th">Code</th><th className="th">Title</th><th className="th">Department</th><th className="th">Credits</th><th className="th">Enrolled</th></tr></thead>
            <tbody>{courses.data.map((c) => (
              <tr key={c.id}><td className="td font-semibold text-brand-700">{c.courseCode}</td><td className="td">{c.courseTitle}</td><td className="td">{c.department?.name || "—"}</td><td className="td">{c.creditHours}</td><td className="td">{(c as Course & { _count?: { enrolments: number } })._count?.enrolments ?? "—"}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function StudentsPage() {
  const courses = useCourses();
  const [courseId, setCourseId] = useState("");
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [studentId, setStudentId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!courseId && courses.data?.length) setCourseId(courses.data[0].id);
  }, [courses.data, courseId]);

  const students = useQuery({
    queryKey: ["enrolments", courseId],
    queryFn: () => api<Array<{ id: string; student: { studentId: string; fullName: string; email: string; programme: string } }>>(`/enrolments?courseId=${courseId}`),
    enabled: Boolean(courseId),
  });
  const found = useQuery({
    queryKey: ["user-search", search],
    queryFn: () => api<Array<{ id: string; studentId: string; fullName: string; email: string }>>(`/users?search=${encodeURIComponent(search)}`),
    enabled: search.trim().length >= 2,
  });

  const enrol = useMutation({
    mutationFn: (id: string) => api("/enrolments", { method: "POST", body: JSON.stringify({ studentId: id, courseId }) }),
    onSuccess: () => { queryClient.invalidateQueries(); setSearch(""); setStudentId(""); setError(""); },
    onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not enrol student."),
  });

  return (
    <>
      <PageHeader title="Students" subtitle="Enrol students in your assigned courses and manage their access." actions={
        <select className="input w-auto" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
          {courses.data?.map((c) => <option key={c.id} value={c.id}>{c.courseCode}</option>)}
        </select>
      } />
      {error && <ErrorBox message={error} />}
      <section className="card-pad mb-6">
        <h2 className="section-title mb-4">Enrol an existing student</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <input className="input" placeholder="Search student ID, name or email" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="input" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
            <option value="">Select a student</option>
            {found.data?.map((u) => <option key={u.id} value={u.id}>{u.studentId} — {u.fullName}</option>)}
          </select>
          <button className="btn-primary" disabled={!studentId || !courseId} onClick={() => enrol.mutate(studentId)}><Plus size={16} /> Enrol student</button>
        </div>
      </section>
      {students.isLoading ? <Spinner /> : !students.data?.length ? <EmptyState title="No students enrolled" /> : (
        <div className="card overflow-hidden">
          <table className="w-full"><thead><tr><th className="th">Student ID</th><th className="th">Name</th><th className="th">Email</th><th className="th">Programme</th></tr></thead>
            <tbody>{students.data.map((e) => <tr key={e.id}><td className="td font-medium">{e.student.studentId}</td><td className="td">{e.student.fullName}</td><td className="td">{e.student.email}</td><td className="td">{e.student.programme || "—"}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function TimetablePage() {
  const courses = useCourses();
  const [courseId, setCourseId] = useState("");
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [form, setForm] = useState({ dayOfWeek: "1", startTime: "09:00", endTime: "11:00", classroomId: "", effectiveStartDate: new Date().toISOString().slice(0, 10), effectiveEndDate: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10) });
  const classrooms = useQuery({ queryKey: ["classrooms"], queryFn: () => api<Classroom[]>("/classrooms") });
  const schedules = useQuery({
    queryKey: ["schedules", courseId],
    queryFn: () => api<Schedule[]>(`/schedules?courseId=${courseId}`),
    enabled: Boolean(courseId),
  });
  useEffect(() => { if (!courseId && courses.data?.length) setCourseId(courses.data[0].id); }, [courses.data, courseId]);
  useEffect(() => { if (!form.classroomId && classrooms.data?.length) setForm((f) => ({ ...f, classroomId: classrooms.data[0].id })); }, [classrooms.data, form.classroomId]);

  const create = useMutation({
    mutationFn: () => api("/schedules", { method: "POST", body: JSON.stringify({ ...form, courseId, dayOfWeek: Number(form.dayOfWeek) }) }),
    onSuccess: () => { queryClient.invalidateQueries(); setError(""); },
    onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not create schedule."),
  });

  return (
    <>
      <PageHeader title="Recurring timetable" subtitle="Configure once; CLASSPOINT displays the lecture on the correct day." actions={
        <select className="input w-auto" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
          {courses.data?.map((c) => <option key={c.id} value={c.id}>{c.courseCode}</option>)}
        </select>
      } />
      {error && <ErrorBox message={error} />}
      <section className="card-pad mb-6">
        <h2 className="section-title mb-4">Add a weekly lecture</h2>
        <div className="grid gap-3 md:grid-cols-4">
          <select className="input" value={form.dayOfWeek} onChange={(e) => setForm({ ...form, dayOfWeek: e.target.value })}>
            {DAY_NAMES.map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select>
          <input className="input" type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
          <input className="input" type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
          <select className="input" value={form.classroomId} onChange={(e) => setForm({ ...form, classroomId: e.target.value })}>
            {classrooms.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input className="input" type="date" value={form.effectiveStartDate} onChange={(e) => setForm({ ...form, effectiveStartDate: e.target.value })} />
          <input className="input" type="date" value={form.effectiveEndDate} onChange={(e) => setForm({ ...form, effectiveEndDate: e.target.value })} />
          <button className="btn-primary md:col-span-2 justify-self-start" disabled={!courseId || !form.classroomId} onClick={() => create.mutate()}><Plus size={16} /> Add schedule</button>
        </div>
      </section>
      {schedules.isLoading ? <Spinner /> : !schedules.data?.length ? <EmptyState title="No schedules configured" /> : (
        <div className="card overflow-hidden">
          <table className="w-full"><thead><tr><th className="th">Day</th><th className="th">Time</th><th className="th">Classroom</th><th className="th">Effective</th><th className="th">Status</th></tr></thead>
            <tbody>{schedules.data.map((s) => (
              <tr key={s.id}><td className="td">{DAY_NAMES[s.dayOfWeek]}</td><td className="td">{s.startTime} – {s.endTime}</td><td className="td">{classrooms.data?.find((c) => c.id === s.classroomId)?.name || "—"}</td><td className="td">{formatDate(s.effectiveStartDate)} – {formatDate(s.effectiveEndDate)}</td><td className="td"><Badge value={s.status} /></td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function TakeAttendancePage() {
  const courses = useCourses();
  const classrooms = useQuery({ queryKey: ["classrooms"], queryFn: () => api<Classroom[]>("/classrooms") });
  const [courseId, setCourseId] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [lectureId, setLectureId] = useState("");
  const [duration, setDuration] = useState("180");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [useFixed, setUseFixed] = useState(false);
  const [adHoc, setAdHoc] = useState(false);
  const [classroomId, setClassroomId] = useState("");
  const [coords, setCoords] = useState<{ latitude: number; longitude: number; accuracy: number } | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => { if (!courseId && courses.data?.length) setCourseId(courses.data[0].id); }, [courses.data, courseId]);
  useEffect(() => { if (!classroomId && classrooms.data?.length) setClassroomId(classrooms.data[0].id); }, [classrooms.data, classroomId]);

  const lectures = useQuery({
    queryKey: ["take-lectures", courseId, date],
    queryFn: () => api<Lecture[]>(`/schedules/today?date=${date}`),
    enabled: Boolean(courseId),
  });
  const courseLectures = lectures.data?.filter((l) => l.courseId === courseId && !l.cancelled) || [];
  useEffect(() => {
    if (lectureId && !courseLectures.some((l) => l.scheduleId === lectureId)) setLectureId("");
  }, [courseLectures, lectureId]); // eslint-disable-line react-hooks/exhaustive-deps
  const lecture = courseLectures.find((l) => l.scheduleId === lectureId) || courseLectures[0] || null;
  // Ad-hoc mode is used when the rep explicitly picks it, or automatically when
  // the selected course has no scheduled lecture on the chosen date.
  const usingAdHoc = adHoc || !lecture;
  const effectiveClassroomId = usingAdHoc ? classroomId : lecture?.classroom?.id || "";

  const activateWith = async (reference: { latitude: number; longitude: number; accuracy: number }) => {
    setBusy(true);
    try {
      await api("/attendance-sessions/activate", {
        method: "POST",
        body: JSON.stringify({
          courseId,
          ...(usingAdHoc ? {} : { scheduleId: lecture!.scheduleId }),
          classroomId: effectiveClassroomId,
          latitude: reference.latitude,
          longitude: reference.longitude,
          gpsAccuracy: reference.accuracy,
          durationMinutes: Number(duration),
          sessionDate: date,
        }),
      });
      setMessage("Attendance is LIVE. Students can now mark themselves present from the student app.");
      queryClient.invalidateQueries();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not start attendance.");
    } finally {
      setBusy(false);
    }
  };

  const take = () => {
    setError("");
    setMessage("");
    setCoords(null);
    if (!effectiveClassroomId) {
      setError("Select a classroom first, or add a timetable entry for this course.");
      return;
    }
    if (useFixed) {
      const room = classrooms.data?.find((c) => c.id === effectiveClassroomId);
      if (!room) {
        setError("Fixed classroom coordinates are not available. Save this classroom in Classroom Settings first.");
        return;
      }
      const reference = { latitude: room.latitude, longitude: room.longitude, accuracy: 0 };
      setCoords(reference);
      void activateWith(reference);
      return;
    }
    if (!navigator.geolocation) {
      setError("Your browser does not support location verification.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const reference = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        };
        setCoords(reference);
        void activateWith(reference);
      },
      (e) => { setError(geoError(e)); setBusy(false); },
      GEO_OPTIONS,
    );
  };

  return (
    <>
      <PageHeader title="Take Attendance" subtitle="Choose any course and lecture, capture your classroom location, and open a verified session immediately — no need to wait for the scheduled start time." />
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card-pad space-y-5 lg:col-span-2">
          {message && <div className="rounded-lg bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{message}</div>}
          {error && <ErrorBox message={error} />}
          {coords && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
              <p className="font-semibold">Reference location captured</p>
              <p className="mt-1">Accuracy: {coords.accuracy.toFixed(1)} m · {coords.latitude.toFixed(6)}, {coords.longitude.toFixed(6)}{useFixed ? " (fixed classroom)" : ""}</p>
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="label">Course</label>
              <select className="input" value={courseId} onChange={(e) => { setCourseId(e.target.value); setLectureId(""); }}>
                <option value="">Select course</option>
                {courses.data?.map((c) => <option key={c.id} value={c.id}>{c.courseCode} — {c.courseTitle}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Lecture date</label>
              <input className="input" type="date" value={date} onChange={(e) => { setDate(e.target.value); setLectureId(""); }} />
            </div>
            <div>
              <label className="label">Lecture</label>
              <select className="input" value={usingAdHoc ? "__adhoc__" : lecture?.scheduleId || ""} onChange={(e) => {
                if (e.target.value === "__adhoc__") { setAdHoc(true); setLectureId(""); }
                else { setAdHoc(false); setLectureId(e.target.value); }
              }}>
                {courseLectures.map((l) => (
                  <option key={l.scheduleId} value={l.scheduleId}>
                    {l.startTime}–{l.endTime} · {l.classroom?.name || "TBA"}
                  </option>
                ))}
                <option value="__adhoc__">Ad-hoc lecture (not on timetable)</option>
              </select>
            </div>
            <div>
              <label className="label">Duration (minutes)</label>
              <input className="input" type="number" min="5" max="720" value={duration} onChange={(e) => setDuration(e.target.value)} />
            </div>
            {usingAdHoc && (
              <div className="md:col-span-2">
                <label className="label">Classroom</label>
                <select className="input" value={classroomId} onChange={(e) => setClassroomId(e.target.value)}>
                  {classrooms.data?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.building ? ` · ${c.building}` : ""}</option>)}
                </select>
                <p className="muted mt-1 text-xs">No timetable lecture is needed for an ad-hoc session — pick the classroom where the class is meeting.</p>
              </div>
            )}
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
            <p className="font-medium text-slate-800">
              {usingAdHoc
                ? `${courses.data?.find((c) => c.id === courseId)?.courseCode || "Course"} · Ad-hoc lecture · ${classrooms.data?.find((c) => c.id === classroomId)?.name || "Select a classroom"}`
                : lecture
                  ? `${lecture.course?.courseCode || "Course"} · ${lecture.startTime}–${lecture.endTime} · ${lecture.classroom?.name || "TBA"}`
                  : "No lecture found for this date"}
            </p>
            <p className="muted mt-1">The session starts the moment you click the button and expires {duration} minutes later, even if the timetable says otherwise. The server controls the expiry time.</p>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={useFixed} onChange={(e) => setUseFixed(e.target.checked)} />
            Use the classroom’s saved coordinates instead of this device (for poor GPS readings)
          </label>
          {useFixed && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <p className="font-semibold">Saved reference point for this classroom</p>
              {(() => {
                const room = classrooms.data?.find((c) => c.id === effectiveClassroomId);
                return room ? (
                  <p className="mt-1">{room.latitude.toFixed(6)}, {room.longitude.toFixed(6)} · radius {room.geofenceRadius} m. Students must be within {room.geofenceRadius} m of this point. If this is not your real location, update it in Classroom Settings or leave this unchecked to use your device GPS.</p>
                ) : (
                  <p className="mt-1">No saved coordinates found for this classroom. Update them in Classroom Settings.</p>
                );
              })()}
            </div>
          )}
          <button className="btn-primary w-full py-3 text-base" disabled={busy || !effectiveClassroomId || !courses.data?.length} onClick={take}>
            <MapPin size={20} /> {busy ? "Starting attendance…" : "TAKE ATTENDANCE"}
          </button>
          {coords && error && <button className="btn-secondary w-full" disabled={busy} onClick={take}>Retry location capture</button>}
          <p className="muted text-xs">Your browser will ask for location permission. Students are verified against the coordinates captured here.</p>
        </section>
        <section className="card-pad">
          <h2 className="section-title mb-4">What happens next</h2>
          <ol className="space-y-3 text-sm text-slate-600">
            <li>1. Your location is captured and stored as the classroom reference point.</li>
            <li>2. The attendance session opens immediately on the server.</li>
            <li>3. Students open the student app and tap <strong>MARK ATTENDANCE</strong>.</li>
            <li>4. Live counts update in the admin app; missing students are marked absent when the session closes or expires.</li>
          </ol>
          <a className="btn-secondary mt-6 w-full" href="#/live">Open live attendance</a>
        </section>
      </div>
    </>
  );
}

export function ActivatePage() {
  const courses = useCourses();
  const [courseId, setCourseId] = useState("");
  const [date] = useState(new Date().toISOString().slice(0, 10));
  const [lectureId, setLectureId] = useState("");
  const [duration, setDuration] = useState("180");
  const [coords, setCoords] = useState<{ latitude: number; longitude: number; accuracy: number } | null>(null);
  const [geoErrorText, setGeoErrorText] = useState("");
  const [message, setMessage] = useState("");
  const queryClient = useQueryClient();

  const lectures = useQuery({ queryKey: ["activate-lectures", courseId, date], queryFn: () => api<Lecture[]>(`/schedules/today?date=${date}`), enabled: Boolean(courseId) });
  const todayLectures = lectures.data?.filter((l) => l.courseId === courseId) || [];
  useEffect(() => { if (lectureId && !todayLectures.some((l) => l.scheduleId === lectureId)) setLectureId(""); }, [lectures.data, lectureId]); // eslint-disable-line react-hooks/exhaustive-deps
  const selected = todayLectures.find((l) => l.scheduleId === lectureId) || null;

  const capture = () => {
    setGeoErrorText("");
    if (!navigator.geolocation) { setGeoErrorText("Your browser does not support location verification."); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => setCoords({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => setGeoErrorText(geoError(e)),
      GEO_OPTIONS,
    );
  };

  const activate = useMutation({
    mutationFn: () => api("/attendance-sessions/activate", {
      method: "POST",
      body: JSON.stringify({
        courseId, scheduleId: lectureId, classroomId: selected?.classroom?.id,
        latitude: coords!.latitude, longitude: coords!.longitude, gpsAccuracy: coords!.accuracy,
        durationMinutes: Number(duration), sessionDate: date,
      }),
    }),
    onSuccess: () => { setMessage("Attendance session activated. The server controls the expiry time — this session stays active even if you close the browser."); setCoords(null); queryClient.invalidateQueries(); },
    onError: (e) => setMessage(e instanceof ApiClientError ? e.message : "Could not activate attendance."),
  });

  return (
    <>
      <PageHeader title="Activate attendance" subtitle="Capture the classroom location, set the duration and open a verified session." />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card-pad space-y-4">
          {message && <div className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-800">{message}</div>}
          <div><label className="label">Course</label><select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}><option value="">Select course</option>{courses.data?.map((c) => <option key={c.id} value={c.id}>{c.courseCode} — {c.courseTitle}</option>)}</select></div>
          <div><label className="label">Scheduled lecture for {formatDate(date)}</label>
            <select className="input" value={lectureId} onChange={(e) => setLectureId(e.target.value)}>
              <option value="">Select lecture</option>
              {todayLectures.map((l) => <option key={l.scheduleId} value={l.scheduleId} disabled={l.cancelled}>{l.course?.courseCode} · {l.startTime}–{l.endTime} · {l.classroom?.name || "TBA"}{l.cancelled ? " (cancelled)" : ""}</option>)}
            </select>
          </div>
          <div><label className="label">Duration (minutes)</label><input className="input" type="number" min="5" max="720" value={duration} onChange={(e) => setDuration(e.target.value)} /></div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm">
            <p className="font-medium">Expiry time</p>
            <p className="muted mt-1">{new Date(Date.now() + Number(duration) * 60000).toLocaleString()} (server recalculates the exact time on activation)</p>
          </div>
          <button className="btn-secondary" onClick={capture}><MapPin size={16} /> Capture classroom GPS</button>
          {coords && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">Location captured · Accuracy: {coords.accuracy.toFixed(1)} m · {coords.latitude.toFixed(6)}, {coords.longitude.toFixed(6)}</div>}
          {geoErrorText && <ErrorBox message={geoErrorText} />}
          <button className="btn-primary w-full" disabled={!selected || !coords || activate.isPending} onClick={() => activate.mutate()}>
            {activate.isPending ? "Activating…" : "ACTIVATE ATTENDANCE"}
          </button>
        </section>
        <section className="card-pad">
          <h2 className="section-title mb-4">How verification works</h2>
          <ol className="space-y-3 text-sm text-slate-600">
            <li>1. Choose the scheduled lecture for today.</li>
            <li>2. Capture the classroom GPS coordinates and accuracy.</li>
            <li>3. Set the session duration. The server stores the start and expiry time.</li>
            <li>4. Students can mark attendance only while the session is active and their device location is inside the configured radius.</li>
            <li>5. When the session expires or is closed, missing students are recorded as absent automatically.</li>
          </ol>
        </section>
      </div>
    </>
  );
}

export function LivePage() {
  const realtime = useAttendanceRealtime();
  const [tick, setTick] = useState(0);
  const queryClient = useQueryClient();
  useEffect(() => { const id = setInterval(() => setTick((t) => t + 1), 1000); return () => clearInterval(id); }, []);
  const sessions = useQuery({ queryKey: ["active-sessions"], queryFn: () => api<ActiveSession[]>("/attendance-sessions/active"), refetchInterval: 5000 });
  const close = useMutation({
    mutationFn: (id: string) => api(`/attendance-sessions/${id}/close`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  void tick;

  return (
    <>
      <PageHeader title="Live attendance" subtitle={realtime ? "Supabase Realtime is active; API polling remains the reliable fallback." : "Updates every 5 seconds from the server; configure Supabase Realtime for instant invalidation."} actions={<RefreshCw size={18} className="text-brand-600" />} />
      {sessions.isLoading ? <Spinner /> : !sessions.data?.length ? <EmptyState title="No active sessions" message="Activate attendance from the timetable to see live counts here." /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sessions.data.map((s) => (
            <section key={s.id} className="card-pad">
              <div className="flex items-start justify-between gap-2"><div><p className="font-semibold">{s.course.courseCode}</p><p className="muted">{s.course.courseTitle}</p></div><Badge value="ACTIVE" /></div>
              <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div><p className="muted">Classroom</p><p className="font-medium">{s.classroom.name}</p></div>
                <div><p className="muted">Time left</p><p className="font-mono font-semibold">{countdown(s.expiryTime)}</p></div>
                <div><p className="muted">Started</p><p className="font-medium">{formatTime(s.startTime)}</p></div>
                <div><p className="muted">Closes</p><p className="font-medium">{formatTime(s.expiryTime)}</p></div>
                <div><p className="muted">Marked present</p><p className="text-xl font-bold text-brand-700">{s._count.records}</p></div>
              </div>
              <button className="btn-secondary mt-5 w-full" disabled={close.isPending} onClick={() => close.mutate(s.id)}><XCircle size={16} /> Close session & finalise</button>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

export function RecordsPage() {
  const courses = useCourses();
  const [courseId, setCourseId] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  useEffect(() => { if (!courseId && courses.data?.length) setCourseId(courses.data[0].id); }, [courses.data, courseId]);

  const params = useMemo(() => new URLSearchParams({ courseId, search, status, sortBy, page: String(page), pageSize: "25" }).toString(), [courseId, search, status, sortBy, page]);
  const report = useQuery({ queryKey: ["report", params], queryFn: () => api<ReportData>(`/reports/attendance?${params}`), enabled: Boolean(courseId) });

  const exportFile = async (format: "csv" | "xlsx" | "pdf") => {
    setError("");
    try { await apiDownload(`/reports/attendance?${params}&format=${format}`, `classpoint-attendance.${format}`); }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Export failed."); }
  };

  return (
    <>
      <PageHeader title="Attendance records" subtitle="Spreadsheet-style view with filters, sorting, pagination and exports." actions={
        <>
          <button className="btn-secondary btn-sm" onClick={() => void exportFile("csv")}><Download size={15} /> CSV</button>
          <button className="btn-secondary btn-sm" onClick={() => void exportFile("xlsx")}><Download size={15} /> XLSX</button>
          <button className="btn-secondary btn-sm" onClick={() => void exportFile("pdf")}><Download size={15} /> PDF</button>
          <button className="btn-secondary btn-sm" onClick={() => window.print()}><Printer size={15} /> Print</button>
        </>
      } />
      {error && <ErrorBox message={error} />}
      <section className="card-pad mb-5">
        <div className="grid gap-3 md:grid-cols-4">
          <select className="input" value={courseId} onChange={(e) => { setCourseId(e.target.value); setPage(1); }}>{courses.data?.map((c) => <option key={c.id} value={c.id}>{c.courseCode}</option>)}</select>
          <input className="input" placeholder="Search ID or name" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option><option value="PRESENT">Present (P)</option><option value="ABSENT">Absent (A)</option><option value="EXCUSED">Excused (E)</option><option value="CANCELLED">Cancelled (C)</option></select>
          <select className="input" value={sortBy} onChange={(e) => setSortBy(e.target.value)}><option value="name">Sort by name</option><option value="percentage">Sort by percentage</option><option value="studentId">Sort by student ID</option></select>
        </div>
      </section>
      {report.isLoading ? <Spinner /> : !report.data?.rows?.length ? <EmptyState title="No records match these filters" /> : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px]">
              <thead><tr>{report.data.columns.map((c) => <th key={c.key} className="th whitespace-nowrap">{c.label}</th>)}</tr></thead>
              <tbody>{report.data.rows.map((row, i) => (
                <tr key={i}>{report.data.columns.map((c) => <td key={c.key} className="td whitespace-nowrap">{String(row[c.key] ?? "")}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm">
            <span className="muted">{report.data.total} students · page {report.data.page}</span>
            <div className="flex gap-2"><button className="btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button><button className="btn-secondary btn-sm" disabled={page * 25 >= report.data.total} onClick={() => setPage((p) => p + 1)}>Next</button></div>
          </div>
        </div>
      )}
    </>
  );
}

export function ReportsPage() {
  const courses = useCourses();
  const [courseId, setCourseId] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { if (!courseId && courses.data?.length) setCourseId(courses.data[0].id); }, [courses.data, courseId]);
  const summary = useQuery({ queryKey: ["overview"], queryFn: () => api<Overview>("/admin/overview") });

  const exportFile = async (format: "csv" | "xlsx" | "pdf") => {
    setError("");
    try { await apiDownload(`/reports/attendance?courseId=${courseId}&format=${format}`, `classpoint-semester-report.${format}`); }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Export failed."); }
  };

  return (
    <>
      <PageHeader title="Reports" subtitle="Daily and semester attendance exports for your assigned courses." actions={
        <select className="input w-auto" value={courseId} onChange={(e) => setCourseId(e.target.value)}>{courses.data?.map((c) => <option key={c.id} value={c.id}>{c.courseCode}</option>)}</select>
      } />
      {error && <ErrorBox message={error} />}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Average attendance" value={`${summary.data?.averageAttendance ?? 0}%`} />
        <StatCard label="Present today" value={summary.data?.presentToday ?? 0} />
        <StatCard label="Absent today" value={summary.data?.absentToday ?? 0} />
      </div>
      <section className="card-pad mt-6">
        <h2 className="section-title mb-2">Export semester report</h2>
        <p className="muted mb-5">Exports include all enrolled students, each attendance date as P/A/E/C, and the attendance percentage.</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => void exportFile("csv")}><Download size={16} /> CSV</button>
          <button className="btn-secondary" onClick={() => void exportFile("xlsx")}><Download size={16} /> Excel (XLSX)</button>
          <button className="btn-secondary" onClick={() => void exportFile("pdf")}><Download size={16} /> PDF</button>
        </div>
      </section>
    </>
  );
}

const EMPTY_CLASSROOM = { name: "", building: "", latitude: "", longitude: "", geofenceRadius: "5.15" };

export function SettingsPage() {
  const classrooms = useQuery({ queryKey: ["classrooms"], queryFn: () => api<Classroom[]>("/classrooms") });
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [locating, setLocating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY_CLASSROOM });

  const payload = () => ({
    name: form.name,
    building: form.building || undefined,
    latitude: Number(form.latitude),
    longitude: Number(form.longitude),
    geofenceRadius: Number(form.geofenceRadius),
  });

  const save = useMutation({
    mutationFn: () =>
      editingId
        ? api(`/classrooms/${editingId}`, { method: "PUT", body: JSON.stringify(payload()) })
        : api("/classrooms", { method: "POST", body: JSON.stringify(payload()) }),
    onSuccess: () => {
      queryClient.invalidateQueries();
      setForm({ ...EMPTY_CLASSROOM });
      setEditingId(null);
      setError("");
      setInfo("Classroom saved. New attendance sessions will use these coordinates.");
    },
    onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not save classroom."),
  });

  const useMyLocation = () => {
    setInfo("");
    setError("");
    if (!navigator.geolocation) {
      setError("Your browser does not support location access.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setForm((f) => ({
          ...f,
          latitude: position.coords.latitude.toFixed(7),
          longitude: position.coords.longitude.toFixed(7),
        }));
        setInfo(`Location captured (accuracy ${position.coords.accuracy.toFixed(1)} m). Save the classroom to apply.`);
        setLocating(false);
      },
      (geoError) => {
        setError(geoError.code === geoError.PERMISSION_DENIED
          ? "Location permission denied. Enable location access and try again."
          : "Could not capture your location. Enable device location services and try again.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  const startEdit = (c: Classroom) => {
    setEditingId(c.id);
    setForm({ name: c.name, building: c.building || "", latitude: String(c.latitude), longitude: String(c.longitude), geofenceRadius: String(c.geofenceRadius) });
    setError("");
    setInfo("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setForm({ ...EMPTY_CLASSROOM });
    setError("");
    setInfo("");
  };

  return (
    <>
      <PageHeader title="Classroom settings" subtitle="Configure fixed classroom locations and geofence radii." />
      {error && <ErrorBox message={error} />}
      {info && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{info}</div>}
      <section className="card-pad mb-6">
        <h2 className="section-title mb-1"><SettingsIcon size={17} className="mr-2 inline" />{editingId ? "Edit classroom" : "Add a classroom"}</h2>
        <p className="muted mb-4 text-sm">Stand where students will sit, then use your live location to capture the exact reference point. Students must be within the radius of this point to mark attendance.</p>
        <div className="grid gap-3 md:grid-cols-3">
          <input className="input" placeholder="Classroom name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="input" placeholder="Building" value={form.building} onChange={(e) => setForm({ ...form, building: e.target.value })} />
          <input className="input" placeholder="Radius (metres)" type="number" step="0.01" value={form.geofenceRadius} onChange={(e) => setForm({ ...form, geofenceRadius: e.target.value })} />
          <input className="input" placeholder="Latitude" type="number" step="any" value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} />
          <input className="input" placeholder="Longitude" type="number" step="any" value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} />
          <div className="flex gap-2">
            <button className="btn-secondary flex-1" type="button" disabled={locating} onClick={useMyLocation}><MapPin size={16} /> {locating ? "Capturing…" : "Use my location"}</button>
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <button className="btn-primary" disabled={!form.name || !form.latitude || !form.longitude || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Saving…" : editingId ? "Update classroom" : "Save classroom"}
          </button>
          {editingId && <button className="btn-secondary" onClick={cancelEdit}>Cancel</button>}
        </div>
      </section>
      {classrooms.isLoading ? <Spinner /> : !classrooms.data?.length ? <EmptyState title="No classrooms configured" /> : (
        <div className="card overflow-hidden">
          <table className="w-full">
            <thead><tr><th className="th">Name</th><th className="th">Building</th><th className="th">Coordinates</th><th className="th">Radius</th><th className="th">Actions</th></tr></thead>
            <tbody>
              {classrooms.data.map((c) => (
                <tr key={c.id}>
                  <td className="td font-medium">{c.name}</td>
                  <td className="td">{c.building || "—"}</td>
                  <td className="td">{c.latitude.toFixed(5)}, {c.longitude.toFixed(5)}</td>
                  <td className="td">{c.geofenceRadius} m</td>
                  <td className="td"><button className="btn-secondary btn-sm" onClick={() => startEdit(c)}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
