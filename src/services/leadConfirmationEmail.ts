import { tenant as backendTenant } from '../config/tenant.config.js'
import { formatLeadConfirmationSummary } from './leadConfirmationEmailCopy.js'
import { sendgridService } from './instances.js'
import type { SureSendLeadInput } from './suresend.js'
import { emailEnabled } from './emailSwitches.js'
import { agentForRecipient } from './emailAgent.js'
import { esc, GOLD, GOLD_TEXT, noteEmail, siteUrl } from './emailLayout.js'
import { emailPhone, phoneDigits, siteConfigNow } from './siteConfig.js'

// Skip estimate: the home-value valuation email (or results page) covers confirmation.
// Skip open_house: the open house thank-you email (openHouseVisitor.ts) replaces it.
const SKIP_FORM_TYPES = new Set(['notification', 'registration', 'estimate', 'open_house'])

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

function headlineFor(input: SureSendLeadInput): string {
  switch (input.formType) {
    case 'tour_request':
      return 'We got your tour request'
    case 'documents_request':
    case 'cma_request':
      return 'We got your document request'
    case 'financing_request':
      return 'We got your pre-approval request'
    default:
      return 'We got your message'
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
  const firstName = input.name?.trim().split(/\s+/)[0]
  const hi = `Hi${firstName ? ` ${firstName}` : ''},`
  const followUp = `${team} will reach out soon.`
  const text = [
    hi,
    '',
    'Thank you for reaching out.',
    '',
    summary,
    '',
    followUp,
    '',
    `If you need us sooner, call ${emailPhone()}.`,
    '',
    backendTenant.brand.siteName,
  ].join('\n')

  const site = siteUrl()
  const agent = await agentForRecipient(input.email)
  const html = noteEmail({
    agent,
    headline: headlineFor(input),
    paragraphs: [
      `${esc(hi)} thank you for reaching out.`,
      ...(summary
        ? [`<span style="display:block;border-left:2px solid ${GOLD};padding:2px 0 2px 12px;">${summary.split('\n').map(esc).join('<br />')}</span>`]
        : []),
      `${esc(followUp)} If you need us sooner, call <a href="tel:${phoneDigits(siteConfigNow().business.phone)}" style="color:${GOLD_TEXT};">${emailPhone()}</a>.`,
    ],
    button: input.mlsNumber
      ? { label: 'See the home', url: `${site}/listing/${encodeURIComponent(input.mlsNumber)}` }
      : { label: 'Keep searching', url: `${site}/search` },
    why: `You get this because you sent a request on ${backendTenant.brand.domainDisplay}.`,
  })

  await sendgridService.send({
    to: { email: input.email, name: input.name },
    fromName: agent.name,
    subject: subjectFor(input),
    html,
    text,
  })
}