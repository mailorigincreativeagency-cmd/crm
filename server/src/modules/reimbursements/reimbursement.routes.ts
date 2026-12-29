import { Router, Request, Response, NextFunction } from "express";

import {
  authenticate,
  requirePermission,
} from "../../middlewares/auth.middleware";

import { ReimbursementController } from "./reimbursement.controller";
import { reimbursementUpload } from "./reimbursement.upload.middleware";


const router = Router();

const reimbursementController = new ReimbursementController();

router.use(authenticate);

// ============================================================
// CLAIM LIST / CREATE
// ============================================================

router.get(
  "/",
  requirePermission("reimbursements.view"),
  reimbursementController.getReimbursements,
);

router.post(
  "/",
  requirePermission("reimbursements.create"),
  reimbursementUpload.fields([
    {
      name: "attachments",
      maxCount: 5,
    },
    {
      name: "qrCode",
      maxCount: 1,
    },
  ]),
  reimbursementController.createReimbursement,
);

// ============================================================
// EXPENSE TYPES
// ============================================================

router.get(
  "/expense-types",
  requirePermission("reimbursements.expense_types.view"),
  reimbursementController.getExpenseTypes,
);

router.get(
  "/expense-types/:id",
  requirePermission("reimbursements.expense_types.view"),
  reimbursementController.getExpenseTypeById,
);

router.post(
  "/expense-types",
  requirePermission("reimbursements.expense_types.create"),
  reimbursementController.createExpenseType,
);

router.patch(
  "/expense-types/:id",
  requirePermission("reimbursements.expense_types.edit"),
  reimbursementController.updateExpenseType,
);

router.delete(
  "/expense-types/:id",
  requirePermission("reimbursements.expense_types.delete"),
  reimbursementController.deleteExpenseType,
);

// ============================================================
// CLAIM DETAIL
// ============================================================

router.get(
  "/:id",
  requirePermission("reimbursements.view"),
  reimbursementController.getReimbursementById,
);

// ============================================================
// CLAIM STATUS
// ============================================================

const requireReimbursementStatusPermission = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const status = req.body?.status;

  if (status === "APPROVED") {
    return requirePermission("reimbursements.approve")(req, res, next);
  }

  if (status === "REJECTED") {
    return requirePermission("reimbursements.reject")(req, res, next);
  }

  return res.status(400).json({
    success: false,
    error: "Status must be APPROVED or REJECTED.",
  });
};

router.patch(
  "/:id/status",
  requireReimbursementStatusPermission,
  reimbursementController.updateReimbursementStatus,
);

// ============================================================
// PAYMENT
// ============================================================

router.post(
  "/:id/pay",
  requirePermission("reimbursements.pay"),
  reimbursementController.markReimbursementAsPaid,
);

export default router;
