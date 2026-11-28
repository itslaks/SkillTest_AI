import { LegalPageShell } from '@/components/legal/legal-page-shell'

export const metadata = {
  title: 'Privacy Policy | SkillTest_AI',
}

export default function PrivacyPolicyPage() {
  return (
    <LegalPageShell title="Privacy Policy">
      <p>
        SkillTest_AI (&ldquo;we&rdquo;, &ldquo;our&rdquo;, &ldquo;us&rdquo;) operates the Mavericks Execution Platform
        for employee training, quiz assessments, and AI-assisted coding evaluations. This Privacy Policy explains what
        information we collect, how we use it, and the rights you have over your personal data.
      </p>

      <h2>1. Data We Collect (Data Minimization)</h2>
      <ul>
        <li><strong>Account Information:</strong> Name, work email address, role (employee, candidate, trainer, reviewer, or admin), and optional employee ID or skills profile.</li>
        <li><strong>Assessment &amp; Training Data:</strong> Quiz answers, coding submissions, AI assistant prompts, test execution results, attendance records, and feedback responses.</li>
        <li><strong>Proctoring &amp; Integrity Signals (with explicit pre-test consent):</strong> Webcam frames/recordings, microphone level checks, tab/window focus events, and clipboard/paste telemetry during active proctored sessions.</li>
        <li><strong>Technical Logs:</strong> IP address for rate limiting and security auditing, and essential session cookies.</li>
      </ul>

      <h2>2. How We Use Your Data</h2>
      <ul>
        <li>To authenticate your account, deliver assigned quizzes and coding assessments, and generate scorecards.</li>
        <li>To verify assessment integrity when proctoring is enabled and consented to prior to starting a test.</li>
        <li>To send transactional notifications (verification links, sign-in codes, assignment alerts, and assessment reports).</li>
      </ul>

      <h2>3. Third-Party Processors &amp; SDKs</h2>
      <p>We audit third-party services and only integrate processors necessary for platform delivery:</p>
      <ul>
        <li><strong>Supabase:</strong> Authentication, database, and private evidence storage.</li>
        <li><strong>SMTP / Resend:</strong> Transactional email delivery.</li>
        <li><strong>AI Evaluation Providers:</strong> Prompt scoring and coding feedback (submitted prompts and code only; never sold or used for advertising).</li>
        <li><strong>Vercel Analytics (Opt-in Only):</strong> Loaded strictly when you accept optional analytics cookies in the cookie banner.</li>
      </ul>

      <h2>4. Children&rsquo;s Privacy</h2>
      <p>
        SkillTest_AI is intended for users aged 16 and older (or the minimum legal age in your jurisdiction). We do not
        knowingly collect personal data from children under 16 without verifiable parental or institutional consent.
      </p>

      <h2>5. Your Rights &amp; Data Deletion</h2>
      <p>
        You may request access, correction, export, or deletion of your personal data at any time via our{' '}
        <a href="/data-deletion" className="text-foreground underline">Data Deletion Request</a> page or by emailing{' '}
        <a href="mailto:privacy@skilltest.ai" className="text-foreground underline">privacy@skilltest.ai</a>.
      </p>
    </LegalPageShell>
  )
}
