import { tenant as backendTenant } from '../config/tenant.config.js'
import { formatLeadConfirmationSummary } from './leadConfirmationEmailCopy.js'
import { sendgridService } from './instances.js'
import type { SureSendLeadInput } from './suresend.js'
import { emailEnabled } from './emailSwitches.js'

const SITE_PHONE = '(954) 280-5673'

// Skip estimate: the home-value valuation email (or results page) covers confirmation.
const SKIP_FORM_TYPES = new Set(['notification', 'registration', 'estimate'])

function subjectFor(input: SureSendLeadInput): string {
  const site = backendTenant.brand.siteName
  switch (input.formType) {
    case 'tour_request':
      return `Tour request received — ${site}`
    case 'documents_request':
    case 'cma_request':
      return `Document request received — ${site}`
    case 'financing_request':
      return `Pre-approval request received — ${site}`
    default:
      return `We received your inquiry — ${site}`
  }
}

/** LI9 — automatic visitor confirmation after property lead forms. */
export async function sendLeadConfirmationEmail(
  input: SureSendLeadInput,
): Promise<void> {
  if (input.intent === 'identify') return
  const formType = input.formType ?? ''
  if (SKIP_FORM_TYPES.has(formType)) return
  if (!(await emailEnabled('inquiryConfirmation'))) return

  const summary = formatLeadConfirmationSummary(input)
  const team = backendTenant.brand.teamName
  const followUp = `${team} will reach out soon.`
  const text = [
    `Hi${input.name ? ` ${input.name}` : ''},`,
    '',
    'Thank you for reaching out.',
    '',
    summary,
    '',
    followUp,
    '',
    `If you need us sooner, call ${SITE_PHONE}.`,
    '',
    backendTenant.brand.siteName,
  ].join('\n')

  const html = text
    .split('\n')
    .map((line) => (line ? `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>` : ''))
    .join('')

  await sendgridService.send({
    to: { email: input.email, name: input.name },
    fromName: team,
    subject: subjectFor(input),
    html,
    text,
  })
}