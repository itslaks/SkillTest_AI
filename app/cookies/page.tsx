import { LegalPageShell } from '@/components/legal/legal-page-shell'

export const metadata = {
  title: 'Cookie Policy | SkillTest_AI',
}

export default function CookiePolicyPage() {
  return (
    <LegalPageShell title="Cookie Policy">
      <p>
        SkillTest_AI uses strictly necessary cookies to keep your session secure, and optional analytics only when you
        explicitly opt in.
      </p>

      <h2>1. Essential Cookies (Always Active)</h2>
      <ul>
        <li><strong>Authentication &amp; Session Cookies (<code>sb-*</code>, <code>st_access_token</code>):</strong> Required to keep you signed in and protect routes against unauthorized access.</li>
        <li><strong>Consent Preference (<code>st_cookie_consent</code>):</strong> Stores your cookie banner choice so we do not repeatedly prompt you.</li>
      </ul>

      <h2>2. Optional Analytics Cookies (Opt-In Only)</h2>
      <ul>
        <li><strong>Vercel Analytics:</strong> Measures aggregate page performance and reliability. It is only loaded if you click &ldquo;Accept all&rdquo; in our cookie consent banner.</li>
      </ul>

      <h2>3. Managing Your Preferences</h2>
      <p>
        You can change your cookie preference at any time by clearing site storage for this domain or using the cookie
        banner controls.
      </p>
    </LegalPageShell>
  )
}
