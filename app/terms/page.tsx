import { LegalPageShell } from '@/components/legal/legal-page-shell'

export const metadata = {
  title: 'Terms of Service | SkillTest_AI',
}

export default function TermsOfServicePage() {
  return (
    <LegalPageShell title="Terms of Service">
      <p>
        By creating an account or accessing SkillTest_AI (Mavericks Execution Platform), you agree to these Terms of
        Service. If you are using the platform on behalf of an organization, you represent that you have authority to
        bind that organization.
      </p>

      <h2>1. Eligibility &amp; Account Responsibilities</h2>
      <ul>
        <li>You must be at least 16 years old (or the minimum legal age in your jurisdiction) to register.</li>
        <li>You are responsible for keeping your credentials and verification links confidential.</li>
        <li>Trainer and administrator accounts may require organizational approval prior to activation.</li>
      </ul>

      <h2>2. Assessment Integrity &amp; Acceptable Use</h2>
      <ul>
        <li>During proctored quizzes or coding tests, you agree not to impersonate another person, use unauthorized external devices, or attempt to bypass sandbox or proctoring controls.</li>
        <li>Automated scraping, denial-of-service attempts, or probing of non-public endpoints is strictly prohibited.</li>
      </ul>

      <h2>3. Intellectual Property &amp; Asset Licenses</h2>
      <ul>
        <li>Organizations retain ownership of their custom quizzes, training materials, and candidate records.</li>
        <li>Typography uses open-source fonts licensed under the SIL Open Font License (Instrument Sans, Instrument Serif, JetBrains Mono) and MIT License (Geist Sans/Mono). Icons use Lucide and Phosphor Icons under MIT License.</li>
      </ul>

      <h2>4. Limitation of Liability</h2>
      <p>
        To the maximum extent permitted by law, SkillTest_AI is provided on an &ldquo;as is&rdquo; and &ldquo;as
        available&rdquo; basis. We are not liable for indirect, incidental, or consequential damages arising from
        platform use.
      </p>

      <h2>5. Business Details &amp; Contact</h2>
      <p>
        SkillTest_AI Technologies · Mavericks Execution Platform · Bengaluru, Karnataka, India. For legal inquiries,
        contact <a href="mailto:legal@skilltest.ai" className="text-foreground underline">legal@skilltest.ai</a>.
      </p>
    </LegalPageShell>
  )
}
