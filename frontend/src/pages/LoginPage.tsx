import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CalendarCheck,
  ChevronDown,
  Eye,
  EyeOff,
  FlaskConical,
  Info,
  KeyRound,
  Lock,
  Mail,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";

import { useAuth } from "@/auth/AuthContext";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Fields";
import { api, errorMessage } from "@/lib/api";
import type { AuthProviders } from "@/lib/types";

export const loginSchema = z.object({
  email: z.string().trim().min(1, "Email is required").email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});
type LoginValues = z.infer<typeof loginSchema>;

/** Messages for the ?error= codes the Microsoft sign-in callback can return. */
export const ENTRA_ERRORS: Record<string, string> = {
  no_account: "Your Microsoft account isn't linked to an attendance account yet. Ask HR to add you.",
  account_inactive: "Your attendance account is inactive. Contact HR.",
  account_mismatch: "This attendance account is linked to a different Microsoft account. Contact HR.",
  entra_denied: "Microsoft sign-in was cancelled.",
  sign_in_expired: "The sign-in took too long or was interrupted. Please try again.",
};
const ENTRA_FAILED = "Microsoft sign-in didn't work. Please try again, or contact IT if it keeps happening.";

// If the providers request fails, offer the password form rather than an empty page.
const FALLBACK: AuthProviders = { password: true, entra: false, dev: false };

function SignInBrand() {
  return (
    <div className="flex items-center gap-3">
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-brand text-on-brand">
        <CalendarCheck className="size-5" aria-hidden />
      </span>
      <div>
        <p className="font-semibold tracking-tight">Nexa Pulse</p>
        <p className="text-xs text-ink-3">Nexa Technologies</p>
      </div>
    </div>
  );
}

function BrandPanel() {
  return (
    <aside className="sign-in-brand tone-secondary relative hidden min-w-0 flex-col justify-between overflow-hidden rounded-overlay p-8 lg:flex xl:p-12">
      <SignInBrand />
      <div className="relative">
        <h2 className="max-w-lg text-3xl font-semibold leading-tight tracking-tight xl:text-5xl">Office attendance and working hours</h2>
        <p className="mt-4 max-w-sm text-base leading-relaxed text-ink-2">Review your working days and office hours from the timesheets uploaded by HR.</p>
      </div>
      <CalendarCheck className="relative size-12 text-on-secondary-muted" strokeWidth={1.5} aria-hidden />
    </aside>
  );
}

function Alert({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  const Icon = tone === "error" ? AlertCircle : Info;
  return (
    <div role="alert" className="mt-5 flex gap-3 rounded-control border border-line bg-surface-2 p-3 text-sm text-ink">
      <Icon className="mt-0.5 size-4 shrink-0" style={{ color: tone === "error" ? "var(--critical)" : "var(--warning)" }} aria-hidden />
      <span>{children}</span>
    </div>
  );
}

/** Text input with a leading icon (and optional trailing control). */
function IconInput({ icon, trailing, ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { icon: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-3" aria-hidden>{icon}</span>
      <Input {...rest} className={trailing ? "h-11! pl-10! pr-11!" : "h-11! pl-10!"} />
      {trailing && <span className="absolute inset-y-0 right-1.5 flex items-center">{trailing}</span>}
    </div>
  );
}

export function LoginPage() {
  const { user, login, devLogin, notice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [error, setError] = useState<string | null>(() => {
    const code = params.get("error");
    return code ? (ENTRA_ERRORS[code] ?? ENTRA_FAILED) : null;
  });
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [devEmail, setDevEmail] = useState("");
  const [devBusy, setDevBusy] = useState(false);
  const providers = useQuery({
    queryKey: ["auth-providers"],
    queryFn: ({ signal }) => api.get<AuthProviders>("/auth/providers", undefined, signal),
    staleTime: Infinity,
    retry: false,
  });
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });
  const { errors, isSubmitting } = form.formState;
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  if (user) return <Navigate to={from} replace />;
  const p = providers.data ?? (providers.isError ? FALLBACK : null);

  const onSubmit = async (v: LoginValues) => {
    setError(null);
    try {
      await login(v.email, v.password);
      navigate(from, { replace: true });
    } catch (e) {
      setError(errorMessage(e));
      form.setValue("password", "");
    }
  };

  const onDevLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setDevBusy(true);
    try {
      await devLogin(devEmail.trim());
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDevBusy(false);
    }
  };

  const passwordField = form.register("password");

  return (
    <div className="grid min-h-dvh bg-bg lg:grid-cols-2 lg:gap-4 lg:p-4">
      <BrandPanel />

      <main className="flex min-w-0 items-center justify-center px-4 py-6 sm:px-8 sm:py-10">
        <div className="w-full max-w-md">
          {/* compact brand header on small screens (the side panel is hidden there) */}
          <div className="mb-6 lg:hidden"><SignInBrand /></div>

          <Card className="p-5 sm:p-8">
            <h1 className="text-3xl font-semibold tracking-tight text-ink">Sign in</h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              {p?.entra ? "Continue with your work Microsoft account." : p?.password ? "Use your work email and password." : "Choose a sign-in option below."}
            </p>

            {error ? <Alert tone="error">{error}</Alert> : notice ? <Alert tone="info">{notice}</Alert> : null}

            {!p ? (
              <div className="mt-6 space-y-3" aria-label="Loading sign-in options">
                <div className="h-11 animate-pulse rounded-lg bg-surface-2" />
                <div className="h-11 animate-pulse rounded-lg bg-surface-2" />
              </div>
            ) : (
              <>
                {p.entra && (
                  <a href={"/api/auth/entra/login?next=" + encodeURIComponent(from)} className={buttonClass("primary", "lg", "mt-6 h-11 w-full")}>
                    <KeyRound className="size-4" aria-hidden />
                    Sign in with Microsoft
                  </a>
                )}

                {p.entra && p.password && (
                  <div className="my-6 flex items-center gap-3 text-xs text-ink-3" aria-hidden>
                    <span className="h-px flex-1 bg-line" />
                    or use a password
                    <span className="h-px flex-1 bg-line" />
                  </div>
                )}

                {p.password && (
                  <form noValidate onSubmit={form.handleSubmit(onSubmit)} className={p.entra ? "space-y-4" : "mt-6 space-y-4"}>
                    <Field label="Email" htmlFor="email" error={errors.email?.message}>
                      <IconInput id="email" type="email" autoComplete="username" placeholder="you@company.com" icon={<Mail className="size-4" />}
                        {...form.register("email")} aria-invalid={!!errors.email} />
                    </Field>
                    <Field label="Password" htmlFor="password" error={errors.password?.message}
                      hint={capsLock ? <span className="inline-flex items-center gap-1 text-ink"><AlertCircle className="size-3.5" style={{ color: "var(--warning)" }} aria-hidden />Caps Lock is on</span> : undefined}>
                      <IconInput
                        id="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        icon={<Lock className="size-4" />}
                        {...passwordField}
                        onKeyUp={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
                        onBlur={(e) => { setCapsLock(false); passwordField.onBlur(e); }}
                        aria-invalid={!!errors.password}
                        trailing={
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            className="inline-flex size-8 items-center justify-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink"
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            aria-pressed={showPassword}
                          >
                            {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                          </button>
                        }
                      />
                    </Field>
                    <Button type="submit" className="h-11 w-full" size="lg" variant={p.entra ? "secondary" : "primary"} loading={isSubmitting}>
                      Sign in
                    </Button>
                  </form>
                )}

                {p.dev && (
                  <details className="group mt-5 rounded-control border border-line-strong bg-surface-2" open={!p.password && !p.entra}>
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium text-ink [&::-webkit-details-marker]:hidden">
                      <FlaskConical className="size-4" style={{ color: "var(--warning)" }} aria-hidden />
                      Development sign-in (no password)
                      <ChevronDown className="ml-auto size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <form onSubmit={onDevLogin} className="space-y-3 border-t border-line px-4 pb-4 pt-3">
                      <p className="text-xs text-ink-3">For local testing only: turned on by DEV_LOGIN_ENABLED and impossible in production.</p>
                      <Field label="Sign in as (email or employee ID)" htmlFor="dev-email">
                        <Input id="dev-email" value={devEmail} onChange={(e) => setDevEmail(e.target.value)} placeholder="e.g. 25298 or name@company.com"
                          autoComplete="off" className="h-10!" />
                      </Field>
                      <Button type="submit" variant="secondary" className="w-full" loading={devBusy} disabled={!devEmail.trim()}>
                        Dev sign-in
                      </Button>
                    </form>
                  </details>
                )}
              </>
            )}
          </Card>

          <p className="mt-6 text-center text-xs leading-relaxed text-ink-3">
            Trouble signing in? Contact HR.
          </p>
        </div>
      </main>
    </div>
  );
}
