/**
 * Next.js instrumentation hook — runs once at server startup.
 *
 * Logs environment diagnostics without crashing the server when optional
 * services (such as SMTP/Resend email delivery) are not configured.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { validateRequiredEnvVars } = await import('@/lib/security/env')
      const { validateEmailConfiguration } = await import('@/lib/email')
      validateRequiredEnvVars()
      const emailConfig = validateEmailConfiguration()
      if (!emailConfig.valid) {
        console.warn(`[EMAIL CONFIG WARNING] ${emailConfig.errors.join(' ')}`)
      }
      for (const warning of emailConfig.warnings) console.warn(`[EMAIL CONFIG WARNING] ${warning}`)
    } catch (err) {
      console.error('[STARTUP ENV WARNING]', err instanceof Error ? err.message : err)
    }
  }
}
