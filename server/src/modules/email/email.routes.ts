// src/modules/email/email.routes.ts
import { Router } from "express";
import { EmailController } from "./email.controller";
import { handleEmailImageUpload } from "./email.assets";
import {
  authenticate,
  requireInternalUser,
  requirePermission,
} from "../../middlewares/auth.middleware";

const router = Router();
const emailController = new EmailController();

router.use(authenticate, requireInternalUser);
router.use(requirePermission("email_center"));

// Templates
router.get("/templates", emailController.getTemplates);
router.get("/templates/:id", emailController.getTemplateById);
router.post("/templates", emailController.createTemplate);
router.put("/templates/:id", emailController.updateTemplate);
router.delete("/templates/:id", emailController.deleteTemplate);

// Recipients
router.get("/recipients", emailController.getRecipients);

// Stats
router.get("/stats", emailController.getStats);

// ✅ Send Email (queues background delivery, returns 202 Accepted)
router.post("/send", emailController.sendEmail);

// Preview compiled email HTML & plain text (server-sanitized & style-inlined)
router.post("/preview", emailController.previewEmail);

// Send test email strictly to the authenticated sender (req.user.email)
router.post("/send-test", emailController.sendTestEmail);

// Upload public Email Center image (stored outside private uploads)
router.post("/images", handleEmailImageUpload, emailController.uploadImage);

// Check background send job progress
router.get("/jobs/:jobId", emailController.getJobStatus);

export default router;
