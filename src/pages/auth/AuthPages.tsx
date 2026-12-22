import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { GraduationCap, ShieldCheck } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { api, ApiClientError } from "../../lib/api";
import { ErrorBox } from "../../components/common/Ui";

function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <div className="hidden flex-1 flex-col justify-between bg-brand-900 p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10"><GraduationCap size={22} /></div>
          <div>
            <p className="text-lg font-bold tracking-wide">CLASSPOINT</p>
            <p className="text-xs text-brand-200">Smart Attendance System</p>
          </div>
        </div>
        <div className="max-w-lg">
          <h2 className="text-4xl font-bold leading-tight">Accurate Attendance.<br />Verified Presence.<br />Smarter Classrooms.</h2>
          <p className="mt-6 text-brand-100">
            GPS-verified attendance, recurring timetables, automatic absence processing and role-based reporting in one secure platform.
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm text-brand-200"><ShieldCheck size={17} /> Server-side verification · Secure sessions · Role-based access</div>
      </div>
      <div className="flex flex-1 items-center justify-center bg-[#f8fbff] px-5 py-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-2 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white"><GraduationCap size={19} /></div>
            <span className="font-bold text-brand-900">CLASSPOINT</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
          <p className="muted mt-2">{subtitle}</p>
          <div className="card-pad mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export function LoginPage({ showRegister = true }: { showRegister?: boolean }) {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/dashboard" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await login(email, password);
      navigate("/dashboard", { replace: true });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to your CLASSPOINT workspace.">
      <form onSubmit={submit} className="space-y-4">
        {error && <ErrorBox message={error} />}
        <div>
          <label className="label">Email address</label>
          <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label className="label">Password</label>
          <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <div className="flex justify-between text-sm">
          <Link to="/forgot-password" className="font-medium text-brand-600 hover:underline">Forgot password?</Link>
          {showRegister && <Link to="/register" className="font-medium text-brand-600 hover:underline">Create account</Link>}
        </div>
      </form>
    </AuthLayout>
  );
}

type Department = { id: string; name: string; code: string };

export function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [form, setForm] = useState({
    fullName: "", studentId: "", email: "", password: "", confirmPassword: "",
    departmentId: "", programme: "", level: "", academicYear: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/dashboard" replace />;

  useEffect(() => {
    api<Department[]>("/departments").then(setDepartments).catch(() => setDepartments([]));
  }, []);

  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await register(form);
      navigate("/dashboard", { replace: true });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Create your account" subtitle="Register with your unique student ID.">
      <form onSubmit={submit} className="space-y-3.5">
        {error && <ErrorBox message={error} />}
        <div><label className="label">Full name</label><input className="input" value={form.fullName} onChange={set("fullName")} required /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Student ID</label><input className="input" value={form.studentId} onChange={set("studentId")} required /></div>
          <div><label className="label">Email</label><input className="input" type="email" value={form.email} onChange={set("email")} required /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Password</label><input className="input" type="password" value={form.password} onChange={set("password")} minLength={8} required /></div>
          <div><label className="label">Confirm password</label><input className="input" type="password" value={form.confirmPassword} onChange={set("confirmPassword")} minLength={8} required /></div>
        </div>
        <div>
          <label className="label">Department</label>
          <select className="input" value={form.departmentId} onChange={set("departmentId")}>
            <option value="">Select department</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.code})</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Programme</label><input className="input" value={form.programme} onChange={set("programme")} /></div>
          <div><label className="label">Level</label><input className="input" value={form.level} onChange={set("level")} placeholder="e.g. 300" /></div>
        </div>
        <div><label className="label">Academic year</label><input className="input" value={form.academicYear} onChange={set("academicYear")} placeholder="e.g. 2025/2026" /></div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Creating account…" : "Create account"}</button>
        <p className="text-center text-sm text-slate-600">Already registered? <Link to="/login" className="font-semibold text-brand-600 hover:underline">Sign in</Link></p>
      </form>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [result, setResult] = useState("");
  const [devToken, setDevToken] = useState("");
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const response = await api<{ message: string; devToken?: string | null }>("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }).catch((e) => { setError(e instanceof ApiClientError ? e.message : "Request failed."); return null; });
    if (response) {
      setResult(response.message);
      setDevToken(response.devToken || "");
    }
  };

  return (
    <AuthLayout title="Reset your password" subtitle="Enter your registered email address.">
      <form onSubmit={submit} className="space-y-4">
        {error && <ErrorBox message={error} />}
        {result && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{result}</div>}
        {devToken && <p className="text-xs text-slate-500">Local development token: <code className="break-all">{devToken}</code></p>}
        <div><label className="label">Email address</label><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <button className="btn-primary w-full">Request reset link</button>
        <Link to="/login" className="block text-center text-sm font-medium text-brand-600 hover:underline">Back to sign in</Link>
      </form>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const token = params.get("token") || "";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      await api("/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) });
      setDone(true);
      setTimeout(() => navigate("/login", { replace: true }), 1200);
    } catch (e) {
      setError(message(e));
    }
  };

  return (
    <AuthLayout title="Choose a new password" subtitle="Your new password must be at least 8 characters.">
      {error && <ErrorBox message={error} />}
      {done ? (
        <p className="text-sm text-emerald-700">Password updated. Redirecting to sign in…</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div><label className="label">New password</label><input className="input" type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
          <button className="btn-primary w-full">Update password</button>
        </form>
      )}
    </AuthLayout>
  );
}
