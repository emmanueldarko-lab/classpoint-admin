import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api, ApiClientError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDate, formatTime } from "../lib/format";
import { Badge, EmptyState, ErrorBox, PageHeader, Spinner } from "../components/common/Ui";

type NotificationItem = { id: string; title: string; message: string; type: string; readStatus: boolean; createdAt: string };

export function NotificationsPage() {
  const queryClient = useQueryClient();
  const items = useQuery({ queryKey: ["notifications"], queryFn: () => api<NotificationItem[]>("/notifications"), refetchInterval: 15000 });
  const mark = useMutation({
    mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: "PUT" }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const markAll = useMutation({
    mutationFn: () => api("/notifications/read-all", { method: "PUT" }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  return (
    <>
      <PageHeader title="Notifications" subtitle="In-app updates from CLASSPOINT." actions={<button className="btn-secondary btn-sm" disabled={markAll.isPending} onClick={() => markAll.mutate()}>Mark all as read</button>} />
      {items.isLoading ? <Spinner /> : !items.data?.length ? <EmptyState title="No notifications yet" /> : (
        <div className="space-y-3">
          {items.data.map((item) => (
            <div key={item.id} className={`card-pad ${item.readStatus ? "" : "border-l-4 border-l-brand-500"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="font-semibold text-slate-900">{item.title}</p><p className="muted mt-1">{item.message}</p></div>
                <div className="flex items-center gap-2"><Badge value={item.type} /><span className="text-xs text-slate-400">{formatDate(item.createdAt)} {formatTime(item.createdAt)}</span></div>
              </div>
              {!item.readStatus && <button className="mt-3 text-xs font-semibold text-brand-600 hover:underline" onClick={() => mark.mutate(item.id)}>Mark as read</button>}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function ProfilePage() {
  const { user, refresh } = useAuth();
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [profile, setProfile] = useState({ fullName: user?.fullName || "", programme: user?.programme || "", level: user?.level || "", academicYear: user?.academicYear || "" });
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "" });

  const saveProfile = useMutation({
    mutationFn: () => api("/profile", { method: "PUT", body: JSON.stringify(profile) }),
    onSuccess: async () => { await refresh(); queryClient.invalidateQueries(); setMessage("Profile updated."); setError(""); },
    onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not save profile."),
  });
  const savePassword = useMutation({
    mutationFn: () => api("/auth/change-password", { method: "POST", body: JSON.stringify(passwords) }),
    onSuccess: () => { setPasswords({ currentPassword: "", newPassword: "" }); setMessage("Password updated."); setError(""); },
    onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not update password."),
  });

  return (
    <>
      <PageHeader title="Profile & security" subtitle="Keep your personal details and password up to date." />
      {error && <ErrorBox message={error} />}
      {message && <div className="mb-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card-pad">
          <h2 className="section-title mb-4">Personal details</h2>
          <div className="space-y-3">
            <div><label className="label">Full name</label><input className="input" value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} /></div>
            <div><label className="label">Student ID</label><input className="input" value={user?.studentId || "—"} disabled /></div>
            <div><label className="label">Email</label><input className="input" value={user?.email || ""} disabled /></div>
            <div><label className="label">Programme</label><input className="input" value={profile.programme} onChange={(e) => setProfile({ ...profile, programme: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Level</label><input className="input" value={profile.level} onChange={(e) => setProfile({ ...profile, level: e.target.value })} /></div>
              <div><label className="label">Academic year</label><input className="input" value={profile.academicYear} onChange={(e) => setProfile({ ...profile, academicYear: e.target.value })} /></div>
            </div>
            <button className="btn-primary" disabled={saveProfile.isPending} onClick={() => saveProfile.mutate()}>Save profile</button>
          </div>
        </section>
        <section className="card-pad">
          <h2 className="section-title mb-4">Change password</h2>
          <div className="space-y-3">
            <div><label className="label">Current password</label><input className="input" type="password" value={passwords.currentPassword} onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })} /></div>
            <div><label className="label">New password</label><input className="input" type="password" minLength={8} value={passwords.newPassword} onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })} /></div>
            <button className="btn-secondary" disabled={!passwords.currentPassword || passwords.newPassword.length < 8 || savePassword.isPending} onClick={() => savePassword.mutate()}>Update password</button>
          </div>
        </section>
      </div>
    </>
  );
}

type Correction = {
  id: string; status: string; reason: string; requestedStatus: string;
  student: { fullName: string; studentId: string | null };
  attendanceRecord: { course: { courseCode: string }; attendanceDate: string; status: string };
};

export function CorrectionReviewPage() {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const items = useQuery({ queryKey: ["corrections"], queryFn: () => api<Correction[]>("/corrections?status=PENDING") });
  const review = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: string }) => api(`/corrections/${id}/review`, { method: "PUT", body: JSON.stringify({ decision, note: decision === "APPROVED" ? "Approved by authorised reviewer" : "Rejected by authorised reviewer" }) }),
    onSuccess: () => queryClient.invalidateQueries(),
    onError: (e) => setError(e instanceof ApiClientError ? e.message : "Could not review request."),
  });
  return (
    <>
      <PageHeader title="Correction requests" subtitle="Review attendance corrections submitted by students." />
      {error && <ErrorBox message={error} />}
      {items.isLoading ? <Spinner /> : !items.data?.length ? <EmptyState title="No pending requests" /> : (
        <div className="space-y-3">
          {items.data.map((item) => (
            <div key={item.id} className="card-pad">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="font-semibold">{item.student.studentId || item.student.fullName} · {item.attendanceRecord.course.courseCode}</p><p className="muted mt-1">{formatDate(item.attendanceRecord.attendanceDate)} · current: {item.attendanceRecord.status} · requested: {item.requestedStatus}</p></div>
                <Badge value={item.status} />
              </div>
              <p className="mt-3 text-sm text-slate-700">{item.reason}</p>
              <div className="mt-4 flex gap-2">
                <button className="btn-primary btn-sm" disabled={review.isPending} onClick={() => review.mutate({ id: item.id, decision: "APPROVED" })}>Approve</button>
                <button className="btn-secondary btn-sm" disabled={review.isPending} onClick={() => review.mutate({ id: item.id, decision: "REJECTED" })}>Reject</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f8fbff] px-5 text-center">
      <div>
        <p className="text-5xl font-bold text-brand-600">404</p>
        <h1 className="mt-3 text-xl font-semibold text-slate-900">Page not found</h1>
        <p className="muted mt-2">The page you requested does not exist.</p>
        <Link to="/dashboard" className="btn-primary mt-5 inline-flex">Go to dashboard</Link>
      </div>
    </div>
  );
}
