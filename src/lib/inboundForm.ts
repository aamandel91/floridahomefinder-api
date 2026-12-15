import multer from 'multer'

/**
 * SendGrid Inbound Parse posts multipart/form-data (to, from, subject, text,
 * html, plus any attachments), which express.json/urlencoded don't read.
 * Fields land on req.body; attachments are held in memory and ignored.
 */
export const inboundForm = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 10 },
}).any()
