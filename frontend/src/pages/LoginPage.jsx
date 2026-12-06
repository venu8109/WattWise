import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Eye, EyeOff, Leaf, LockKeyhole, Mail, Sparkles, Zap } from "lucide-react";
import toast from "react-hot-toast";
import {
  authenticateAccount,
  isMockMode,
  registerAccount,
  resendVerificationEmail,
  verifyEmailAddress,
} from "../api/client.js";
import { Button } from "../components/ui/Button.jsx";
import ThemeToggle from "../components/ui/ThemeToggle.jsx";

const fadeUp = {
  hidden: { opacity: 0, y: 18 },
  visible: { opacity: 1, y: 0 },
};

export default function LoginPage({ onLogin }) {
  const [isRegister, setIsRegister] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [verificationEmail, setVerificationEmail] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const reduceMotion = useReducedMotion();

  async function submit(event) {
    event.preventDefault();
    if (isRegister && name.trim().length < 2) {
      toast.error("Enter your name to create an account.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      toast.error("Your password must be at least 8 characters.");
      return;
    }
    setSubmitting(true);
    try {
      if (isRegister) {
        const result = await registerAccount({ email: email.trim(), password, displayName: name });
        if (result.session) {
          toast.success("Preview session started.");
          onLogin(result.session, rememberMe);
        } else {
          setVerificationEmail(result.email || email.trim());
          setVerificationCode("");
          toast.success("We sent a verification code to your email.");
        }
      } else {
        const session = await authenticateAccount({ email: email.trim(), password });
        toast.success(isMockMode ? "Preview session started." : "Welcome back!");
        onLogin(session, rememberMe);
      }
    } catch (error) {
      const errorCode = error.response?.data?.error?.code;
      if (errorCode === "email_not_verified" || errorCode === "email_delivery_failed") {
        setVerificationEmail(email.trim());
        setVerificationCode("");
      }
      toast.error(error.response?.data?.error?.message || error.message || "We couldn't complete your request. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitVerification(event) {
    event.preventDefault();
    if (!/^\d{6}$/.test(verificationCode)) {
      toast.error("Enter the six-digit verification code.");
      return;
    }

    setSubmitting(true);
    try {
      await verifyEmailAddress(verificationEmail, verificationCode);
      const session = await authenticateAccount({ email: verificationEmail, password });
      toast.success("Email verified. Welcome to Watt-Wise!");
      onLogin(session, rememberMe);
    } catch (error) {
      toast.error(error.response?.data?.error?.message || "We couldn't verify your email. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function resendCode() {
    setSubmitting(true);
    try {
      await resendVerificationEmail(verificationEmail);
      toast.success("If this account needs verification, a code has been sent.");
    } catch (error) {
      toast.error(error.response?.data?.error?.message || "We couldn't resend the verification code.");
    } finally {
      setSubmitting(false);
    }
  }

  function returnToSignIn() {
    setVerificationEmail("");
    setVerificationCode("");
    setIsRegister(false);
  }

  function demoLogin() {
    setEmail("demo@wattwise.app");
    setPassword("wattwise-demo");
    toast.success("Demo account details filled in.");
  }

  return (
    <main className="auth-page">
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />
      <div className="ambient ambient-three" aria-hidden="true" />

      <header className="auth-topbar">
        <a className="brand-lockup" href="/" aria-label="Watt-Wise home">
          <span className="brand-mark"><Zap size={19} fill="currentColor" /></span>
          <span>Watt<span className="brand-light">-Wise</span></span>
        </a>
        <div className="auth-topbar-actions">
          <span className="topbar-prompt">{isRegister ? "Already have an account?" : "New to Watt-Wise?"}</span>
          <button
            type="button"
            className="text-action"
            onClick={() => {
              setVerificationEmail("");
              setIsRegister(!isRegister);
            }}
          >
            {isRegister ? "Sign in" : "Create account"}
          </button>
          <ThemeToggle />
        </div>
      </header>

      <section className="auth-layout">
        <motion.div
          className="auth-story"
          initial={reduceMotion ? false : "hidden"}
          animate="visible"
          variants={{ visible: { transition: { staggerChildren: 0.12 } } }}
        >
          <motion.div className="eyebrow" variants={fadeUp}>
            <span className="eyebrow-dot" /> YOUR HOME, IN A BETTER LIGHT
          </motion.div>
          <motion.h1 variants={fadeUp}>
            Use energy
            <br />
            <span className="headline-accent">more wisely.</span>
          </motion.h1>
          <motion.p className="story-copy" variants={fadeUp}>
            Understand your usage, see what comes next, and find small changes
            that make a meaningful difference.
          </motion.p>

          <motion.div className="preview-card glass-card" variants={fadeUp}>
            <div className="preview-header">
              <div>
                <p className="preview-label">ENERGY INSIGHT</p>
                <h2>Your home is trending smarter</h2>
              </div>
              <span className="insight-icon"><Leaf size={18} /></span>
            </div>
            <div className="mini-chart" role="img" aria-label="Decorative energy usage trend, decreasing over the week">
              <div className="chart-gridline gridline-one" />
              <div className="chart-gridline gridline-two" />
              <svg viewBox="0 0 460 110" preserveAspectRatio="none" aria-hidden="true">
                <defs>
                  <linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="var(--accent)" stopOpacity=".24" />
                    <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d="M0 81 C27 75 37 36 68 47 S103 79 135 61 174 22 205 39 240 72 275 58 309 30 339 43 370 79 400 56 432 30 460 35 L460 110 L0 110Z" fill="url(#chartFill)" />
                <path d="M0 81 C27 75 37 36 68 47 S103 79 135 61 174 22 205 39 240 72 275 58 309 30 339 43 370 79 400 56 432 30 460 35" fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
                <circle cx="400" cy="56" r="5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="3" />
              </svg>
            </div>
            <div className="preview-footer">
              <span>THIS WEEK</span>
              <span className="trend-positive"><Sparkles size={13} /> 8.4% less than last week</span>
            </div>
          </motion.div>

          <motion.div className="story-footnote" variants={fadeUp}>
            <span className="avatar-stack" aria-hidden="true">
              <i>R</i><i>A</i><i>M</i>
            </span>
            <span>Thoughtful insights for a brighter home.</span>
          </motion.div>
        </motion.div>

        <motion.section
          className="auth-card glass-card"
          initial={reduceMotion ? false : { opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.55, ease: "easeOut" }}
          aria-labelledby="auth-title"
        >
          <div className="form-heading">
            <span className="form-icon"><Zap size={20} /></span>
            <p className="form-kicker">{verificationEmail ? "VERIFY EMAIL" : isRegister ? "GET STARTED" : "WELCOME BACK"}</p>
            <h2 id="auth-title">{verificationEmail ? "Check your inbox" : isRegister ? "Create your account" : "Sign in to your home"}</h2>
            <p>{verificationEmail
              ? `Enter the six-digit code sent to ${verificationEmail}.`
              : isRegister ? "A more mindful energy routine starts here." : "Your energy story is ready when you are."}</p>
          </div>

          {verificationEmail ? (
            <form className="auth-form" onSubmit={submitVerification} noValidate>
              <label className="field-label" htmlFor="verification-code">Verification code</label>
              <span className="input-wrap verification-code-wrap">
                <input
                  id="verification-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={verificationCode}
                  onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="6-digit code"
                  required
                />
              </span>
              <Button className="submit-button" type="submit" disabled={submitting}>
                {submitting ? "Please wait..." : "Verify email"}
                {!submitting && <ArrowRight size={17} />}
              </Button>
              <div className="verification-actions">
                <button type="button" className="verification-link" onClick={resendCode} disabled={submitting}>Resend code</button>
                <button type="button" className="verification-link" onClick={returnToSignIn} disabled={submitting}>Back to sign in</button>
              </div>
            </form>
          ) : (
            <form className="auth-form" onSubmit={submit} noValidate>
              <AnimatePresence initial={false}>
                {isRegister && (
                  <motion.label
                    className="field-label"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                  >
                    Your name
                    <span className="input-wrap">
                      <input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Alex Morgan" />
                    </span>
                  </motion.label>
                )}
              </AnimatePresence>
              <label className="field-label">
                Email address
                <span className="input-wrap">
                  <Mail size={17} aria-hidden="true" />
                  <input
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    required
                  />
                </span>
              </label>
              <div className="field-label">
                <label htmlFor="password">Password</label>
                <span className="input-wrap">
                  <LockKeyhole size={17} aria-hidden="true" />
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={isRegister ? "new-password" : "current-password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="At least 8 characters"
                    minLength={8}
                    required
                  />
                  <button
                    className="password-toggle"
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </span>
              </div>
              {!isRegister && (
                <div className="form-options">
                  <label className="remember-check">
                    <input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />
                    <span>Remember me</span>
                  </label>
                  <button className="text-action small" type="button" onClick={() => toast("Password reset is not configured for local accounts yet.")}>Forgot password?</button>
                </div>
              )}
              <Button className="submit-button" type="submit" disabled={submitting}>
                {submitting ? "Please wait..." : isRegister ? "Create account" : "Sign in"}
                {!submitting && <ArrowRight size={17} />}
              </Button>
            </form>
          )}

          {isMockMode && !verificationEmail && (
            <>
              <div className="divider"><span>OR</span></div>
              <Button className="demo-button" variant="secondary" type="button" onClick={demoLogin}>
                <Sparkles size={16} /> Try the demo account
              </Button>
            </>
          )}
          <p className="legal-copy">
            By continuing, you agree to our <button type="button" onClick={() => toast("Terms will be published with the project release.")}>Terms</button> and <button type="button" onClick={() => toast("Privacy details will be published with the project release.")}>Privacy Policy</button>.
          </p>
        </motion.section>
      </section>
      <footer className="auth-footer"><span>© 2026 Watt-Wise</span><span className="footer-status"><i /> Energy insights, made human</span></footer>
    </main>
  );
}
