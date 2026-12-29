import { Router, Request, Response, NextFunction } from "express";
import {
  authenticate,
  requireInternalUser,
  requirePermission,
} from "../../middlewares/auth.middleware";
import { getClientIp } from "../../utils/getIp";
import { AppError } from "../../utils/AppError";
import { isAdminRoleName } from "../roles/access-guards";
import {
  crmService,
  resolveCrmScopeLevel,
  type CrmActivityEntityType,
  type CrmConsentEntityType,
} from "./crm.service";
import {
  convertLeadSchema,
  createCompanySchema,
  createConsentLogSchema,
  createContactSchema,
  createCrmActivitySchema,
  createDealSchema,
  createFollowUpSchema,
  createLeadSchema,
  createPipelineStageSchema,
  moveDealSchema,
  reorderPipelineStagesSchema,
  updateCompanySchema,
  updateContactSchema,
  updateCrmActivitySchema,
  updateDealSchema,
  updateLeadSchema,
  updatePipelineStageSchema,
  updateSetupSchema,
} from "./crm.validation";

const router = Router();

// Strictly internal users only (default deny)
router.use(authenticate, requireInternalUser);

function actorFromReq(req: Request) {
  return {
    id: req.user!.id,
    workspaceId: req.user!.workspaceId,
    role: req.user!.role,
    permissions: req.user!.permissions ?? [],
    teamId: req.user!.teamId ?? null,
    ipAddress: getClientIp(req),
  };
}

function parseOrThrow<T>(schema: any, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const first = result.error.issues?.[0];
    throw new AppError(
      first?.message || "Invalid input.",
      400,
      "VALIDATION_ERROR",
    );
  }
  return result.data as T;
}

function permissionForEntityType(entityType: string): string | null {
  if (entityType === "LEAD") return "crm_leads";
  if (entityType === "COMPANY") return "crm_companies";
  if (entityType === "CONTACT") return "crm_contacts";
  if (entityType === "DEAL") return "crm_deals";
  return null;
}

function assertAnyCrmPermission(req: Request) {
  const perms = req.user?.permissions ?? [];
  if (
    !perms.includes("crm_leads") &&
    !perms.includes("crm_companies") &&
    !perms.includes("crm_contacts") &&
    !perms.includes("crm_deals")
  ) {
    throw new AppError("Forbidden", 403, "FORBIDDEN");
  }
}

function assertEntityPermission(req: Request, entityType: string) {
  const required = permissionForEntityType(entityType);
  if (!required) {
    throw new AppError(
      "Unsupported CRM entity type.",
      400,
      "INVALID_ENTITY_TYPE",
    );
  }
  if (!(req.user?.permissions ?? []).includes(required)) {
    throw new AppError(
      `You don't have permission: ${required}`,
      403,
      "FORBIDDEN",
    );
  }
}

function assertSetupAdmin(req: Request) {
  if (!isAdminRoleName(req.user?.role)) {
    throw new AppError(
      "Only an Admin can change CRM setup.",
      403,
      "ADMIN_ONLY",
    );
  }
}

// ==================== VERTICAL SETUP ====================
router.get(
  "/setup",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await crmService.getWorkspaceSetup(req.user!.workspaceId);
      res.json({
        success: true,
        data: {
          ...data,
          scopeLevel: resolveCrmScopeLevel(actorFromReq(req)),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  "/setup",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertSetupAdmin(req);
      const parsed = parseOrThrow<any>(updateSetupSchema, req.body);
      const data = await crmService.updateWorkspaceSetup(
        actorFromReq(req),
        parsed,
      );
      res.json({
        success: true,
        data: {
          ...data,
          scopeLevel: resolveCrmScopeLevel(actorFromReq(req)),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ==================== OWNERS ====================
router.get(
  "/owners",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertAnyCrmPermission(req);
      const data = await crmService.listOwners(actorFromReq(req));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// ==================== LEADS ====================
const leadsRouter = Router();
leadsRouter.use(requirePermission("crm_leads"));

leadsRouter.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await crmService.listLeads(actorFromReq(req), {
      search: req.query.search ? String(req.query.search) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      source: req.query.source ? String(req.query.source) : undefined,
      ownerId: req.query.ownerId ? String(req.query.ownerId) : undefined,
      page: req.query.page,
      pageSize: req.query.pageSize,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

leadsRouter.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await crmService.getLeadById(
      actorFromReq(req),
      String(req.params.id),
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

leadsRouter.post("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = parseOrThrow(createLeadSchema, req.body);
    const data = await crmService.createLead(actorFromReq(req), parsed);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

leadsRouter.post(
  "/:id/convert",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow<any>(convertLeadSchema, req.body || {});
      const data = await crmService.convertLead(
        actorFromReq(req),
        String(req.params.id),
        parsed,
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

leadsRouter.put("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = parseOrThrow(updateLeadSchema, req.body);
    const data = await crmService.updateLead(
      actorFromReq(req),
      String(req.params.id),
      parsed,
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

leadsRouter.delete(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await crmService.deleteLead(actorFromReq(req), String(req.params.id));
      res.json({ success: true, message: "Lead deleted." });
    } catch (err) {
      next(err);
    }
  },
);

router.use("/leads", leadsRouter);

// ==================== COMPANIES ====================
const companiesRouter = Router();
companiesRouter.use(requirePermission("crm_companies"));

companiesRouter.get(
  "/",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await crmService.listCompanies(actorFromReq(req), {
        search: req.query.search ? String(req.query.search) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
        ownerId: req.query.ownerId ? String(req.query.ownerId) : undefined,
        page: req.query.page,
        pageSize: req.query.pageSize,
      });
      res.json({ success: true, ...data });
    } catch (err) {
      next(err);
    }
  },
);

companiesRouter.get(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await crmService.getCompanyById(
        actorFromReq(req),
        String(req.params.id),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

companiesRouter.post(
  "/",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow(createCompanySchema, req.body);
      const data = await crmService.createCompany(actorFromReq(req), parsed);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

companiesRouter.put(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow(updateCompanySchema, req.body);
      const data = await crmService.updateCompany(
        actorFromReq(req),
        String(req.params.id),
        parsed,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

companiesRouter.delete(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await crmService.deleteCompany(actorFromReq(req), String(req.params.id));
      res.json({ success: true, message: "Company deleted." });
    } catch (err) {
      next(err);
    }
  },
);

router.use("/companies", companiesRouter);

// ==================== CONTACTS ====================
const contactsRouter = Router();
contactsRouter.use(requirePermission("crm_contacts"));

contactsRouter.get(
  "/",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await crmService.listContacts(actorFromReq(req), {
        search: req.query.search ? String(req.query.search) : undefined,
        companyId: req.query.companyId
          ? String(req.query.companyId)
          : undefined,
        ownerId: req.query.ownerId ? String(req.query.ownerId) : undefined,
        page: req.query.page,
        pageSize: req.query.pageSize,
      });
      res.json({ success: true, ...data });
    } catch (err) {
      next(err);
    }
  },
);

contactsRouter.get(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await crmService.getContactById(
        actorFromReq(req),
        String(req.params.id),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

contactsRouter.post(
  "/",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow(createContactSchema, req.body);
      const data = await crmService.createContact(actorFromReq(req), parsed);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

contactsRouter.put(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow(updateContactSchema, req.body);
      const data = await crmService.updateContact(
        actorFromReq(req),
        String(req.params.id),
        parsed,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

contactsRouter.delete(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await crmService.deleteContact(actorFromReq(req), String(req.params.id));
      res.json({ success: true, message: "Contact deleted." });
    } catch (err) {
      next(err);
    }
  },
);

router.use("/contacts", contactsRouter);

// ==================== CONSENT & DND LOGS ====================
router.get(
  "/consent",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const entityType = String(req.query.entityType || "").toUpperCase();
      const entityId = String(req.query.entityId || "").trim();
      if (entityType !== "LEAD" && entityType !== "CONTACT") {
        throw new AppError(
          "entityType must be LEAD or CONTACT.",
          400,
          "INVALID_ENTITY_TYPE",
        );
      }
      assertEntityPermission(req, entityType);
      if (!entityId) {
        throw new AppError("entityId is required.", 400, "VALIDATION_ERROR");
      }
      const data = await crmService.listConsentLogs(
        actorFromReq(req),
        entityType as CrmConsentEntityType,
        entityId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/consent",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow<any>(createConsentLogSchema, req.body);
      assertEntityPermission(req, parsed.entityType);
      const data = await crmService.recordConsent(actorFromReq(req), parsed);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// ==================== PIPELINE STAGES ====================
const stagesRouter = Router();
stagesRouter.use(requirePermission("crm_deals"));

stagesRouter.get(
  "/",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await crmService.listPipelineStages(req.user!.workspaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

stagesRouter.post(
  "/",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow(createPipelineStageSchema, req.body);
      const data = await crmService.createPipelineStage(
        actorFromReq(req),
        parsed,
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

stagesRouter.patch(
  "/reorder",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow<{ stageIds: string[] }>(
        reorderPipelineStagesSchema,
        req.body,
      );
      const data = await crmService.reorderPipelineStages(
        actorFromReq(req),
        parsed.stageIds,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

stagesRouter.put(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow(updatePipelineStageSchema, req.body);
      const data = await crmService.updatePipelineStage(
        actorFromReq(req),
        String(req.params.id),
        parsed,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

stagesRouter.delete(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await crmService.deletePipelineStage(
        actorFromReq(req),
        String(req.params.id),
      );
      res.json({ success: true, message: "Pipeline stage deleted." });
    } catch (err) {
      next(err);
    }
  },
);

router.use("/pipeline-stages", stagesRouter);

// ==================== DEALS ====================
const dealsRouter = Router();
dealsRouter.use(requirePermission("crm_deals"));

dealsRouter.get(
  "/",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await crmService.listDeals(actorFromReq(req), {
        search: req.query.search ? String(req.query.search) : undefined,
        stageId: req.query.stageId ? String(req.query.stageId) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
        companyId: req.query.companyId
          ? String(req.query.companyId)
          : undefined,
        ownerId: req.query.ownerId ? String(req.query.ownerId) : undefined,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

dealsRouter.get(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await crmService.getDealById(
        actorFromReq(req),
        String(req.params.id),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

dealsRouter.post(
  "/",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow(createDealSchema, req.body);
      const data = await crmService.createDeal(actorFromReq(req), parsed);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

dealsRouter.patch(
  "/:id/move",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow<{
        stageId: string;
        position: number;
        lostReason?: string | null;
      }>(moveDealSchema, req.body);
      const data = await crmService.moveDeal(
        actorFromReq(req),
        String(req.params.id),
        parsed,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

dealsRouter.put(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow(updateDealSchema, req.body);
      const data = await crmService.updateDeal(
        actorFromReq(req),
        String(req.params.id),
        parsed,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

dealsRouter.delete(
  "/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await crmService.deleteDeal(actorFromReq(req), String(req.params.id));
      res.json({ success: true, message: "Deal deleted." });
    } catch (err) {
      next(err);
    }
  },
);

router.use("/deals", dealsRouter);

// ==================== FOLLOW-UPS (TASKS) ====================
router.get(
  "/follow-ups",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const entityType = String(req.query.entityType || "").toUpperCase();
      const entityId = String(req.query.entityId || "").trim();
      assertEntityPermission(req, entityType);
      if (!entityId) {
        throw new AppError("entityId is required.", 400, "VALIDATION_ERROR");
      }
      const data = await crmService.listFollowUps(
        actorFromReq(req),
        entityType as CrmActivityEntityType,
        entityId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/follow-ups",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow<any>(createFollowUpSchema, req.body);
      assertEntityPermission(req, parsed.entityType);
      const data = await crmService.createFollowUp(actorFromReq(req), parsed);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// ==================== ACTIVITIES / NOTES TIMELINE ====================
router.get(
  "/activities",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const entityType = String(req.query.entityType || "").toUpperCase();
      const entityId = String(req.query.entityId || "").trim();
      assertEntityPermission(req, entityType);
      if (!entityId) {
        throw new AppError("entityId is required.", 400, "VALIDATION_ERROR");
      }
      const data = await crmService.listActivities(
        actorFromReq(req),
        entityType as CrmActivityEntityType,
        entityId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/activities",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseOrThrow<any>(createCrmActivitySchema, req.body);
      assertEntityPermission(req, parsed.entityType);
      const data = await crmService.createActivity(actorFromReq(req), parsed);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  "/activities/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await crmService.getActivityById(
        actorFromReq(req),
        String(req.params.id),
      );
      assertEntityPermission(req, existing.entityType);
      const parsed = parseOrThrow(updateCrmActivitySchema, req.body);
      const data = await crmService.updateActivity(
        actorFromReq(req),
        String(req.params.id),
        parsed,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/activities/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await crmService.getActivityById(
        actorFromReq(req),
        String(req.params.id),
      );
      assertEntityPermission(req, existing.entityType);
      await crmService.deleteActivity(
        actorFromReq(req),
        String(req.params.id),
      );
      res.json({ success: true, message: "Note deleted." });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
