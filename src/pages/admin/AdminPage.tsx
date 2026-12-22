import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError, api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate } from "../../lib/format";
import { ErrorBox, PageHeader, Spinner } from "../../components/common/Ui";

type Course = { id: string; courseCode: string; courseTitle: string };
type User = { id: string; fullName: string; studentId: string | null; email: string; role: string };
type Setting = { key: string; value: string };

type Tab = "overview" | "departments" | "semesters" | "assign" | "roles" | "settings";

export function AdminPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("overview");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const isSuper = user?.role === "SUPER_ADMIN";

  const departments = useQuery({ queryKey: ["departments"], queryFn: () => api<Array<{ id: string; name: string; code: string }>>("/departments") });
  const semesters = useQuery({ queryKey: ["semesters"], queryFn: () => api<Array<{ id: string; name: string; academicYear: string; startDate: string; endDate: string; status: string }>>("/semesters") });
  const courses = useQuery({ queryKey: ["courses"], queryFn: () => api<Course[]>("/courses") });
  const users = useQuery({ queryKey: ["admin-users"], queryFn: () => api<User[]>("/users") });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api<Setting[]>("/settings"), enabled: isSuper });

  const invalidate = () => { queryClient.invalidateQueries(); setMessage("Saved successfully."); setError(""); };

  const createDepartment = useMutation({
    mutationFn: (form: FormData) => api("/departments", { method: "POST", body: JSON.stringify({ name: form.get("name"), code: form.get("code") }) }),
    onSuccess: invalidate, onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not save department."),
  });
  const createSemester = useMutation({
    mutationFn: (form: FormData) => api("/semesters", { method: "POST", body: JSON.stringify({ name: form.get("name"), academicYear: form.get("academicYear"), startDate: form.get("startDate"), endDate: form.get("endDate") }) }),
    onSuccess: invalidate, onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not save semester."),
  });
  const assign = useMutation({
    mutationFn: (form: FormData) => api("/course-administrators", { method: "POST", body: JSON.stringify({ userId: form.get("userId"), courseId: form.get("courseId") }) }),
    onSuccess: invalidate, onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not assign representative."),
  });
  const changeRole = useMutation({
    mutationFn: (form: FormData) => api(`/users/${form.get("userId")}/role`, { method: "PUT", body: JSON.stringify({ role: form.get("role") }) }),
    onSuccess: invalidate, onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not update role."),
  });
  const saveSetting = useMutation({
    mutationFn: (form: FormData) => api(`/settings?key=${form.get("key")}`, { method: "PUT", body: JSON.stringify({ value: form.get("value") }) }),
    onSuccess: invalidate, onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not save setting."),
  });

  const submit = (fn: (form: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    fn(new FormData(event.currentTarget));
    event.currentTarget.reset();
  };

  const tabs: Array<[Tab, string]> = [
    ["overview", "Overview"],
    ["departments", "Departments"],
    ["semesters", "Semesters"],
    ["assign", "Assign representatives"],
    ["roles", "User roles"],
    ...(isSuper ? [["settings", "System settings"] as [Tab, string]] : []),
  ];

  return (
    <>
      <PageHeader title={isSuper ? "Platform administration" : "Institution administration"} subtitle="Manage the structural records and permissions that CLASSPOINT uses." />
      <div className="mb-6 flex flex-wrap gap-2">
        {tabs.map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)} className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === key ? "bg-brand-600 text-white" : "border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"}`}>{label}</button>
        ))}
      </div>
      {error && <ErrorBox message={error} />}
      {message && <div className="mb-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</div>}

      {tab === "overview" && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="card-pad"><p className="muted">Courses</p><p className="mt-1 text-2xl font-bold">{courses.data?.length ?? 0}</p></div>
          <div className="card-pad"><p className="muted">Departments</p><p className="mt-1 text-2xl font-bold">{departments.data?.length ?? 0}</p></div>
          <div className="card-pad"><p className="muted">Users</p><p className="mt-1 text-2xl font-bold">{users.data?.length ?? 0}</p></div>
        </div>
      )}

      {tab === "departments" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="card-pad"><h2 className="section-title mb-4">Add department</h2>
            <form onSubmit={submit((f) => createDepartment.mutate(f))} className="space-y-3">
              <input className="input" name="name" placeholder="Department name" required />
              <input className="input" name="code" placeholder="Code (e.g. CSC)" required />
              <button className="btn-primary">Save department</button>
            </form>
          </section>
          <section className="card-pad"><h2 className="section-title mb-4">Departments</h2>
            {departments.isLoading ? <Spinner /> : <ul className="space-y-2 text-sm">{departments.data?.map((d) => <li key={d.id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2"><span>{d.name}</span><span className="font-semibold text-brand-700">{d.code}</span></li>)}</ul>}
          </section>
        </div>
      )}

      {tab === "semesters" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="card-pad"><h2 className="section-title mb-4">Add semester</h2>
            <form onSubmit={submit((f) => createSemester.mutate(f))} className="grid gap-3 sm:grid-cols-2">
              <input className="input" name="name" placeholder="e.g. Semester 1" required />
              <input className="input" name="academicYear" placeholder="e.g. 2025/2026" required />
              <input className="input" type="date" name="startDate" required />
              <input className="input" type="date" name="endDate" required />
              <button className="btn-primary sm:col-span-2">Save semester</button>
            </form>
          </section>
          <section className="card-pad"><h2 className="section-title mb-4">Semesters</h2>
            {semesters.isLoading ? <Spinner /> : <ul className="space-y-2 text-sm">{semesters.data?.map((s) => <li key={s.id} className="rounded-lg bg-slate-50 px-3 py-2"><span className="font-medium">{s.name} · {s.academicYear}</span><p className="muted">{formatDate(s.startDate)} – {formatDate(s.endDate)}</p></li>)}</ul>}
          </section>
        </div>
      )}

      {tab === "assign" && (
        <section className="card-pad max-w-2xl"><h2 className="section-title mb-4">Assign a course representative</h2>
          <form onSubmit={submit((f) => assign.mutate(f))} className="grid gap-3 sm:grid-cols-2">
            <select className="input" name="userId" required><option value="">Select user</option>{users.data?.map((u) => <option key={u.id} value={u.id}>{u.fullName} ({u.email})</option>)}</select>
            <select className="input" name="courseId" required><option value="">Select course</option>{courses.data?.map((c) => <option key={c.id} value={c.id}>{c.courseCode}</option>)}</select>
            <button className="btn-primary sm:col-span-2">Assign representative</button>
          </form>
          <p className="muted mt-3 text-xs">Assigning a representative also updates that user’s role to COURSE_REPRESENTATIVE.</p>
        </section>
      )}

      {tab === "roles" && (
        <section className="card-pad max-w-2xl"><h2 className="section-title mb-4">Change a user role</h2>
          <form onSubmit={submit((f) => changeRole.mutate(f))} className="grid gap-3 sm:grid-cols-2">
            <select className="input" name="userId" required><option value="">Select user</option>{users.data?.map((u) => <option key={u.id} value={u.id}>{u.fullName} — {u.role}</option>)}</select>
            <select className="input" name="role" required><option value="STUDENT">Student</option><option value="COURSE_REPRESENTATIVE">Course representative</option><option value="UNIVERSITY_ADMIN">University admin</option>{isSuper && <option value="SUPER_ADMIN">Super admin</option>}</select>
            <button className="btn-primary sm:col-span-2">Update role</button>
          </form>
        </section>
      )}

      {tab === "settings" && isSuper && (
        <section className="card-pad max-w-2xl"><h2 className="section-title mb-4">System settings</h2>
          <form onSubmit={submit((f) => saveSetting.mutate(f))} className="grid gap-3 sm:grid-cols-2">
            <input className="input" name="key" list="setting-keys" placeholder="Setting key" required />
            <datalist id="setting-keys">
              <option value="gps_accuracy_threshold_m" />
              <option value="geofence_accuracy_tolerance" />
            </datalist>
            <input className="input" name="value" placeholder="Value" required />
            <button className="btn-primary sm:col-span-2">Save setting</button>
          </form>
          <div className="mt-5 space-y-2 text-sm">{settings.data?.map((s) => <div key={s.key} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2"><code>{s.key}</code><span className="font-medium">{s.value}</span></div>)}</div>
        </section>
      )}
    </>
  );
}
