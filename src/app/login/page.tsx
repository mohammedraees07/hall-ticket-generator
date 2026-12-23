"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, Eye, EyeOff, QrCode, Wallet } from "lucide-react";
import { useAuth } from "@/lib/auth/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ThemeToggle } from "@/components/theme-toggle";
import { CollegeSeal } from "@/components/college-seal";

const STEPS = [
  { icon: Wallet, title: "Fees cleared", text: "Accounts confirms that no dues are pending." },
  { icon: ClipboardCheck, title: "Ticket issued", text: "The exam cell issues it to the student portal." },
  { icon: QrCode, title: "Verified at the gate", text: "A QR code confirms each ticket is genuine." },
];

function Seal({ size }: { size: number }) {
  return (
    <div className="rounded-full bg-white p-1.5 shrink-0 flex items-center justify-center aspect-square">
      <CollegeSeal collegeName="P A COLLEGE OF ENGINEERING" centerText="PACE" subText="EXAMINATION CELL" year="ESTD 1999" size={size} />
    </div>
  );
}

export default function LoginPage() {
  const { login, loading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await login(email, password);
      if (!res.success) {
        setError(res.error || "Sign-in failed. Check your email and password.");
      }
    } catch {
      setError("Could not sign in. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.1fr_1fr] bg-[var(--background)] text-[var(--foreground)]">
      <aside className="login-brand hidden lg:flex flex-col justify-between p-12 xl:p-16">
        <div className="flex items-center gap-4">
          <Seal size={76} />
          <div>
            <p className="text-lg font-semibold leading-tight">P A College of Engineering</p>
            <p className="text-sm opacity-75 mt-1">Autonomous Examination Cell</p>
          </div>
        </div>

        <div className="max-w-md">
          <p className="text-4xl font-bold tracking-tight leading-[1.15]">Hall tickets, from application to exam gate.</p>
          <ul className="mt-10 space-y-6">
            {STEPS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <Icon size={20} className="mt-0.5 shrink-0 opacity-80" />
                <div>
                  <p className="font-semibold">{title}</p>
                  <p className="text-sm opacity-75 mt-0.5">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-sm opacity-60">Mangaluru, Karnataka</p>
      </aside>

      <main className="relative flex flex-col justify-center px-6 py-16 sm:px-12">
        <div className="absolute top-5 right-5">
          <ThemeToggle />
        </div>

        <div className="w-full max-w-sm mx-auto">
          <div className="lg:hidden flex items-center gap-3 mb-10">
            <Seal size={52} />
            <div>
              <p className="font-semibold leading-tight">P A College of Engineering</p>
              <p className="text-xs text-[var(--muted-foreground)] mt-0.5">Autonomous Examination Cell</p>
            </div>
          </div>

          <h1 className="text-2xl font-bold tracking-tight">Sign in</h1>
          <p className="text-sm text-[var(--muted-foreground)] mt-1.5">Use your college email. Students and staff sign in here.</p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            {error && (
              <p role="alert" className="rounded-[5px] border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-600 dark:text-red-400">
                {error}
              </p>
            )}

            <Input
              label="Email"
              aria-label="Email"
              type="email"
              required
              autoFocus
              placeholder="name@pace.ac.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              className="h-11 text-sm"
            />

            <div className="relative">
              <Input
                label="Password"
                aria-label="Password"
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                className="h-11 text-sm pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-0 bottom-0 h-11 w-11 flex items-center justify-center text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            <Button type="submit" className="w-full h-11 text-sm" disabled={submitting || loading}>
              {submitting ? "Signing in..." : "Sign in"}
            </Button>
          </form>

          <div className="mt-8 pt-6 border-t border-[var(--border)] flex items-center justify-between text-sm">
            <span className="text-[var(--muted-foreground)]">Checking a hall ticket?</span>
            <Link href="/verify" className="font-semibold inline-flex items-center gap-1.5 hover:underline underline-offset-4">
              Verify without signing in <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
