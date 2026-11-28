import { LegalPageShell } from '@/components/legal/legal-page-shell'

export const metadata = {
  title: 'Refund & Billing Policy | SkillTest_AI',
}

export default function RefundPolicyPage() {
  return (
    <LegalPageShell title="Refund & Billing Policy">
      <p>
        SkillTest_AI commits to transparent pricing with zero hidden fees, no surprise setup charges, and straightforward
        cancellation and refund terms.
      </p>

      <h2>1. No Hidden Fees</h2>
      <ul>
        <li>All plan pricing, seat limits, and usage allowances are disclosed upfront in your organization agreement or checkout summary before any charge is made.</li>
        <li>There are no mandatory onboarding surcharges, hidden proctoring fees, or automatic undisclosed add-ons.</li>
      </ul>

      <h2>2. 14-Day Refund Window</h2>
      <ul>
        <li>New paid organizational subscriptions may request a full refund within 14 calendar days of the initial purchase if the platform has not been used for live production cohorts exceeding 10 candidate attempts.</li>
        <li>Duplicate charges or billing errors are refunded in full within 5–7 business days.</li>
      </ul>

      <h2>3. Cancellations</h2>
      <p>
        You may cancel recurring billing at any time before your next renewal date by contacting{' '}
        <a href="mailto:billing@skilltest.ai" className="text-foreground underline">billing@skilltest.ai</a>. Access
        continues through the end of the current paid period.
      </p>
    </LegalPageShell>
  )
}
