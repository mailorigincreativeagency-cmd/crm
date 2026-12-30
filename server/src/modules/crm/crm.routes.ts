import { Router, Request, Response, NextFunction } from "express";
import multer from "multer";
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
  crmImportService,
  MAX_IMPORT_FILE_BYTES,
  type ColumnMapping,
  type ImportDuplicateMode,
} from "./crm-import.service";
import { crmPhase1BService } from "./crm-phase1b.service";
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

function assertLeadImportAllowed(req: Request) {
  const role = req.user?.role;
  const perms = req.user?.permissions ?? [];
  const allowed =
    isAdminRoleName(role) ||
    role === "Manager" ||
    perms.includes("crm_scope_all");
  if (!allowed) {
    throw new AppError(
      "Only an Admin or Manager can import leads.",
      403,
      "IMPORT_FORBIDDEN",
    );
  }
}

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMPORT_FILE_BYTES, files: 1 },
});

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

// Lead Import routes (MUST be registered before /:id)
const importRouter = Router();
importRouter.use((req: Request, _res: Response, next: NextFunction) => {
  try {
    assertLeadImportAllowed(req);
    next();
  } catch (err) {
    next(err);
  }
});

importRouter.get(
  "/template",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const fmt =
        String(req.query.format || "csv").toLowerCase() === "xlsx"
          ? "xlsx"
          : "csv";
      const setup = await crmService.getWorkspaceSetup(req.user!.workspaceId);
      const file = await crmImportService.generateTemplate(
        fmt,
        setup.verticalType,
      );
      res.setHeader("Content-Type", file.contentType);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${file.fileName}"`,
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(file.buffer);
    } catch (err) {
      next(err);
    }
  },
);

importRouter.post(
  "/parse",
  (req: Request, res: Response, next: NextFunction) => {
    importUpload.single("file")(req, res, (err: any) => {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return next(
            new AppError(
              "File exceeds the 5 MB upload limit.",
              400,
              "FILE_TOO_LARGE",
            ),
          );
        }
        return next(
          new AppError(err.message || "File upload failed.", 400, "UPLOAD_ERROR"),
        );
      }
      next();
    });
  },
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        throw new AppError("Please upload a .csv or .xlsx file.", 400, "NO_FILE");
      }
      const data = await crmImportService.parseUpload(
        actorFromReq(req),
        req.file.buffer,
        req.file.originalname || "leads.csv",
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

importRouter.post(
  "/preview",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const uploadId = String(req.body?.uploadId || "").trim();
      const mapping = (req.body?.mapping || {}) as ColumnMapping;
      const mode: ImportDuplicateMode =
        String(req.body?.duplicateMode || "SKIP").toUpperCase() === "UPDATE"
          ? "UPDATE"
          : "SKIP";
      if (!uploadId) {
        throw new AppError("uploadId is required.", 400, "VALIDATION_ERROR");
      }
      const data = await crmImportService.previewImport(
        actorFromReq(req),
        uploadId,
        mapping,
        mode,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

importRouter.post(
  "/confirm",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const uploadId = String(req.body?.uploadId || "").trim();
      const mapping = (req.body?.mapping || {}) as ColumnMapping;
      const mode: ImportDuplicateMode =
        String(req.body?.duplicateMode || "SKIP").toUpperCase() === "UPDATE"
          ? "UPDATE"
          : "SKIP";
      if (!uploadId) {
        throw new AppError("uploadId is required.", 400, "VALIDATION_ERROR");
      }
      const data = await crmImportService.confirmImport(
        actorFromReq(req),
        uploadId,
        mapping,
        mode,
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

importRouter.get(
  "/error-report/:logId",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const report = await crmImportService.getErrorReport(
        req.user!.workspaceId,
        String(req.params.logId),
      );
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${report.fileName}"`,
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(report.csv);
    } catch (err) {
      next(err);
    }
  },
);

importRouter.get(
  "/logs",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await crmImportService.listImportLogs(req.user!.workspaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

leadsRouter.use("/import", importRouter);

leadsRouter.get(
  "/check-duplicate",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await crmService.checkLeadDuplicate(actorFromReq(req), {
        email: req.query.email ? String(req.query.email) : undefined,
        phone: req.query.phone ? String(req.query.phone) : undefined,
        altPhone: req.query.altPhone ? String(req.query.altPhone) : undefined,
        excludeId: req.query.excludeId ? String(req.query.excludeId) : undefined,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

leadsRouter.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customFilters: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.query)) {
      if (k.startsWith("cf_") && typeof v === "string" && v.trim()) {
        customFilters[k.slice(3)] = v.trim();
      }
    }
    const data = await crmService.listLeads(actorFromReq(req), {
      search: req.query.search ? String(req.query.search) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      source: req.query.source ? String(req.query.source) : undefined,
      ownerId: req.query.ownerId ? String(req.query.ownerId) : undefined,
      city: req.query.city ? String(req.query.city) : undefined,
      state: req.query.state ? String(req.query.state) : undefined,
      service: req.query.service ? String(req.query.service) : undefined,
      courseLevel: req.query.courseLevel
        ? String(req.query.courseLevel)
        : undefined,
      intakeYear: req.query.intakeYear
        ? String(req.query.intakeYear)
        : undefined,
      callOutcome: req.query.callOutcome
        ? String(req.query.callOutcome)
        : undefined,
      preferredLanguage: req.query.preferredLanguage
        ? String(req.query.preferredLanguage)
        : undefined,
      dateFrom: req.query.dateFrom ? String(req.query.dateFrom) : undefined,
      dateTo: req.query.dateTo ? String(req.query.dateTo) : undefined,
      sortBy: req.query.sortBy ? String(req.query.sortBy) : undefined,
      sortDir: req.query.sortDir ? String(req.query.sortDir) : undefined,
      customFilters:
        Object.keys(customFilters).length > 0 ? customFilters : undefined,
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
        contactType: req.query.contactType
          ? String(req.query.contactType)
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

// ==================== PHASE 1B: CUSTOM LEAD STAGES ====================
router.get(
  "/lead-stages",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertAnyCrmPermission(req);
      const data = await crmPhase1BService.listLeadStages(req.user!.workspaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.post(
  "/lead-stages",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      const data = await crmPhase1BService.createLeadStage(
        req.user!.workspaceId,
        {
          label: String(req.body?.label || ""),
          slug: req.body?.slug ? String(req.body.slug) : undefined,
          color: req.body?.color ? String(req.body.color) : null,
        },
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.patch(
  "/lead-stages/reorder",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      const stageIds = Array.isArray(req.body?.stageIds)
        ? req.body.stageIds.map(String)
        : [];
      const data = await crmPhase1BService.reorderLeadStages(
        req.user!.workspaceId,
        stageIds,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.put(
  "/lead-stages/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      const data = await crmPhase1BService.updateLeadStage(
        req.user!.workspaceId,
        String(req.params.id),
        {
          label:
            req.body?.label !== undefined ? String(req.body.label) : undefined,
          color:
            req.body?.color !== undefined
              ? req.body.color
                ? String(req.body.color)
                : null
              : undefined,
          isActive:
            req.body?.isActive !== undefined
              ? Boolean(req.body.isActive)
              : undefined,
        },
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.delete(
  "/lead-stages/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      const moveTo = req.query.moveTo
        ? String(req.query.moveTo)
        : req.body?.moveToStageSlug
          ? String(req.body.moveToStageSlug)
          : null;
      const data = await crmPhase1BService.deleteLeadStage(
        req.user!.workspaceId,
        String(req.params.id),
        moveTo,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// ==================== PHASE 1B: CUSTOM LEAD FIELDS ====================
router.get(
  "/custom-fields",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertAnyCrmPermission(req);
      const data = await crmPhase1BService.listCustomFields(
        req.user!.workspaceId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.post(
  "/custom-fields",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      const ft = String(req.body?.fieldType || "").toUpperCase();
      if (!["TEXT", "NUMBER", "DATE", "DROPDOWN"].includes(ft)) {
        throw new AppError(
          "fieldType must be TEXT, NUMBER, DATE, or DROPDOWN.",
          400,
          "VALIDATION_ERROR",
        );
      }
      const data = await crmPhase1BService.createCustomField(
        req.user!.workspaceId,
        {
          label: String(req.body?.label || ""),
          fieldKey: req.body?.fieldKey ? String(req.body.fieldKey) : undefined,
          fieldType: ft as any,
          options: Array.isArray(req.body?.options)
            ? req.body.options.map(String)
            : [],
          isRequired: Boolean(req.body?.isRequired),
        },
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.put(
  "/custom-fields/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      const data = await crmPhase1BService.updateCustomField(
        req.user!.workspaceId,
        String(req.params.id),
        {
          label:
            req.body?.label !== undefined ? String(req.body.label) : undefined,
          options: Array.isArray(req.body?.options)
            ? req.body.options.map(String)
            : undefined,
          isRequired:
            req.body?.isRequired !== undefined
              ? Boolean(req.body.isRequired)
              : undefined,
          isActive:
            req.body?.isActive !== undefined
              ? Boolean(req.body.isActive)
              : undefined,
        },
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.delete(
  "/custom-fields/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      await crmPhase1BService.deleteCustomField(
        req.user!.workspaceId,
        String(req.params.id),
      );
      res.json({ success: true, message: "Custom field deleted." });
    } catch (err) {
      next(err);
    }
  },
);

// ==================== PHASE 1B: ASSIGNMENT RULES ====================
router.get(
  "/assignment-rules",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      const data = await crmPhase1BService.listAssignmentRules(
        req.user!.workspaceId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.get(
  "/assignment-rules/logs",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      const data = await crmPhase1BService.listAssignmentLogs(
        req.user!.workspaceId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.post(
  "/assignment-rules",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      const data = await crmPhase1BService.createAssignmentRule(
        actorFromReq(req),
        {
          name: String(req.body?.name || ""),
          matchSource: req.body?.matchSource
            ? String(req.body.matchSource)
            : null,
          matchService: req.body?.matchService
            ? String(req.body.matchService)
            : null,
          matchCity: req.body?.matchCity ? String(req.body.matchCity) : null,
          assigneeIds: Array.isArray(req.body?.assigneeIds)
            ? req.body.assigneeIds.map(String)
            : [],
          priority: Number.isFinite(Number(req.body?.priority))
            ? Number(req.body.priority)
            : 0,
          fallbackUnassigned:
            req.body?.fallbackUnassigned !== undefined
              ? Boolean(req.body.fallbackUnassigned)
              : true,
          isActive:
            req.body?.isActive !== undefined
              ? Boolean(req.body.isActive)
              : true,
        },
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.put(
  "/assignment-rules/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      const data = await crmPhase1BService.updateAssignmentRule(
        actorFromReq(req),
        String(req.params.id),
        req.body || {},
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.delete(
  "/assignment-rules/:id",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertLeadImportAllowed(req);
      await crmPhase1BService.deleteAssignmentRule(
        req.user!.workspaceId,
        String(req.params.id),
      );
      res.json({ success: true, message: "Assignment rule deleted." });
    } catch (err) {
      next(err);
    }
  },
);

// ==================== PHASE 1B: PRIVACY ERASURE (ADMIN ONLY) ====================
router.post(
  "/privacy/erase",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertSetupAdmin(req);
      const entityType = String(req.body?.entityType || "").toUpperCase();
      if (entityType !== "LEAD" && entityType !== "CONTACT") {
        throw new AppError(
          "entityType must be LEAD or CONTACT.",
          400,
          "INVALID_ENTITY_TYPE",
        );
      }
      const entityId = String(req.body?.entityId || "").trim();
      if (!entityId) {
        throw new AppError("entityId is required.", 400, "VALIDATION_ERROR");
      }
      const data = await crmPhase1BService.erasePerson(actorFromReq(req), {
        entityType: entityType as "LEAD" | "CONTACT",
        entityId,
        confirm: req.body?.confirm === true,
        reason: req.body?.reason ? String(req.body.reason) : null,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);
router.get(
  "/privacy/erasure-logs",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertSetupAdmin(req);
      const data = await crmPhase1BService.listErasureLogs(
        req.user!.workspaceId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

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
        req.query.type ? String(req.query.type) : undefined,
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
