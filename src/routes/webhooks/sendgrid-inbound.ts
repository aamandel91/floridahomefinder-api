import { Router } from 'express'
import config from '../../config.js'
import SendGridService, { decodeAssignment } from '../../services/sendgrid.js'
import { sendgridService, repliersClientsService, logger } from '../../services/instances.js'
import { findAssignedAgentByEmail } from '../../services/suresend.js'
import { inboundForm } from '../../lib/inboundForm.js'
import { fallbackAgentEmail } from '../../services/siteConfig.js'

const router = Router()

router.post('/', inboundForm, async (req, res, next) => {
  try {
    const expectedSecret = config.sendgrid.inbound_signing_secret
    if (expectedSecret) {
      const authHeader = (req.headers['authorization'] as string) || ''
      const provided = authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length)
        : ''
      if (provided !== expectedSecret) {
        logger.warn('[webhook:sendgrid-inbound] missing/incorrect Authorization: Bearer')
        return res.status(401).json({ error: 'unauthorized' })
      }
    }

    const fields = (req.body as Record<string, unknown>) || {}
    const to = String(fields['to'] || '')
    const from = String(fields['from'] || '')
    const subject = String(fields['subject'] || '')
    const text = String(fields['text'] || '')
    const html = String(fields['html'] || '')

    const fromParsed = parseEmailAddress(from)
    const assignmentToken = extractAssignmentToken(to)
    const assignment = assignmentToken ? decodeAssignment(assignmentToken) : null

    let agentEmail = await fallbackAgentEmail()
    let routedToAssigned = false

    if (assignment) {
      try {
        const current = await repliersClientsService.getCurrentAssignedAgent(
          String(assignment.userId),
        )
        const expectedEmail = process.env['REPLIERS_AGENT_EMAIL']
        if (
          current &&
          Number(current.agentId) === Number(assignment.agentId) &&
          expectedEmail
        ) {
          agentEmail = expectedEmail
          routedToAssigned = true
        }
      } catch (err) {
        logger.error(
          { err, data: { assignment } },
          '[webhook:sendgrid-inbound] assignment lookup failed',
        )
      }
    }

    // Andy 2026-12-14: replies go to the buyer's assigned agent in SureSend.
    let agentName: string | undefined
    if (!routedToAssigned && fromParsed.email) {
      try {
        const agent = await findAssignedAgentByEmail(fromParsed.email)
        if (agent) {
          agentEmail = agent.email
          agentName = agent.name
          routedToAssigned = true
        }
      } catch (err) {
        logger.error({ err }, '[webhook:sendgrid-inbound] SureSend agent lookup failed')
      }
    }

    logger.info(
      {
        data: {
          from: fromParsed.email,
          to,
          subject,
          assignment,
          routedToAssigned,
          forwardingTo: agentEmail,
        },
      },
      '[webhook:sendgrid-inbound] received',
    )

    try {
      await sendgridService.forwardReplyToAgent({
        agentEmail,
        ...(agentName ? { agentName } : {}),
        fromClient: {
          email: fromParsed.email,
          ...(fromParsed.name ? { name: fromParsed.name } : {}),
        },
        subject,
        bodyText: text,
        ...(html ? { bodyHtml: html } : {}),
      })
    } catch (err) {
      logger.error({ err }, '[webhook:sendgrid-inbound] forward failed')
    }

    res.json({
      ok: true,
      routed: routedToAssigned ? 'assigned-agent' : 'fallback',
    })
  } catch (err) {
    next(err)
  }
})

function parseEmailAddress(raw: string): { email: string; name?: string } {
  const match = raw.match(/^\s*"?([^"<]*)"?\s*<([^>]+)>\s*$/)
  if (match) {
    const email = (match[2] || '').trim()
    const name = (match[1] || '').trim()
    return name ? { email, name } : { email }
  }
  return { email: raw.trim() }
}

function extractAssignmentToken(toAddress: string): string | null {
  const match = toAddress.match(/reply\+([A-Za-z0-9_-]+)@/)
  return match ? match[1]! : null
}

export default router
