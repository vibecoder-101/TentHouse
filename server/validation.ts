import { z } from 'zod';
import {
  BOOKING_ACTIONS,
  ISSUE_TYPES,
  ITEM_UNITS,
  MAINTENANCE_STATUSES,
  OUTBOUND_METHODS,
  RENTAL_MODES,
  RETURN_METHODS,
  normalizeBookingWindow,
  normalizeWindowFromIso,
} from './availability.ts';

export const SAFE_IMAGE_REGEX =
  /^(?:https:\/\/[^\s]+|\/images\/[\w.-]+|data:image\/(?:webp|png|jpeg);base64,[a-zA-Z0-9+/=]+)$/;

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const PHONE_ALLOWED_REGEX = /^[+()\d\s.-]+$/;
const ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/;

export const textSchema = z.string().trim().min(1).max(4000);
export const optionalTextSchema = z.string().trim().max(4000).optional();
export const safeIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(ID_REGEX, 'ID may only contain letters, numbers, dashes, underscores, dots, and colons.');
export const imageSchema = z
  .string()
  .max(2_000_000)
  .regex(
    SAFE_IMAGE_REGEX,
    'Use an https:// URL, /images/... asset, or base64 webp/png/jpeg data URI.'
  );
export const optionalImageSchema = imageSchema.or(z.literal(''));
export const nonNegativeIntSchema = z.number().int().nonnegative().max(100_000_000);
export const positiveIntSchema = z.number().int().positive().max(100_000_000);
export const signedIntDeltaSchema = z.number().int().min(-100_000_000).max(100_000_000);

export const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Enter a valid phone number.')
  .max(30, 'Phone number is too long.')
  .regex(PHONE_ALLOWED_REGEX, 'Phone number contains invalid characters.')
  .refine((val) => {
    const digits = val.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15;
  }, 'Enter a phone number with 10 to 15 digits.');

const baseEntry = {
  id: textSchema,
  name: textSchema,
  code: textSchema,
  active: z.boolean(),
};

export const auditLogSchema = z.object({
  id: textSchema,
  timestamp: textSchema,
  actor: textSchema,
  role: textSchema,
  locationId: textSchema,
  action: textSchema,
  entity: textSchema,
  details: textSchema,
});

export const profileSchema = z.object({
  name: textSchema,
  tagline: textSchema,
  logo: optionalImageSchema,
  email: z.email(),
  phone: textSchema,
  intro: textSchema,
  heroTitle: textSchema,
  heroAccent: textSchema,
  heroBody: textSchema,
  gallery: z.array(z.object({ image: imageSchema, alt: textSchema })).min(1).max(12),
  aboutTitle: textSchema,
  aboutBody: textSchema,
  aboutPhoto: imageSchema,
  footer: textSchema,
  deliveryNote: textSchema,
  estimateNote: textSchema,
  approvalNote: textSchema,
  deliveryFee: nonNegativeIntSchema,
  collectionFee: nonNegativeIntSchema,
  steps: z.array(z.object({ title: textSchema, body: textSchema })).min(1).max(12),
});

export const locationSchema = z
  .object({
    ...baseEntry,
    badge: textSchema,
    city: textSchema,
    phone: textSchema,
    email: z.email(),
    hours: textSchema,
    address: textSchema,
    timeZone: textSchema,
    supportsPickup: z.boolean(),
    supportsDelivery: z.boolean(),
  })
  .refine((l) => l.supportsPickup || l.supportsDelivery, 'Select pickup or delivery.');

export const categorySchema = z.object({
  ...baseEntry,
  image: optionalImageSchema,
  shortDesc: z.string(),
});

export const itemSchema = z.object({
  ...baseEntry,
  image: optionalImageSchema,
  shortDesc: z.string(),
  categoryId: textSchema,
  description: z.string(),
  material: z.string(),
  popular: z.boolean().optional(),
  unit: z.enum(ITEM_UNITS),
  dailyRate: nonNegativeIntSchema,
  hourlyRate: nonNegativeIntSchema,
});

export const inventoryRecordSchema = z.object({
  locationId: textSchema,
  itemId: textSchema,
  onHandQty: nonNegativeIntSchema,
  maintenanceQty: nonNegativeIntSchema,
  adminBlockQty: nonNegativeIntSchema,
});

export const businessSchema = z
  .object({
    revision: nonNegativeIntSchema,
    history: z.array(auditLogSchema).optional(),
    profile: profileSchema,
    locations: z
      .array(locationSchema)
      .refine((rows) => rows.some((l) => l.active), 'Keep at least one branch active.'),
    categories: z.array(categorySchema),
    items: z.array(itemSchema),
    inventory: z.array(inventoryRecordSchema),
  })
  .superRefine((data, ctx) => {
    const fail = (message: string, path?: (string | number)[]) =>
      ctx.addIssue({ code: 'custom', message, ...(path ? { path } : {}) });

    for (const [key, rows] of [
      ['categories', data.categories],
      ['items', data.items],
      ['locations', data.locations],
    ] as const) {
      if (
        new Set(rows.map((r) => r.id)).size !== rows.length ||
        new Set(rows.map((r) => r.code.toUpperCase())).size !== rows.length
      ) {
        fail('Use unique IDs and codes for branches, categories and items.', [key]);
      }
    }

    const categoryIds = new Set(data.categories.map((c) => c.id));
    if (data.items.some((i) => !categoryIds.has(i.categoryId))) {
      fail('Select a valid category.', ['items']);
    }

    for (let idx = 0; idx < data.inventory.length; idx++) {
      const row = data.inventory[idx];
      if (row.maintenanceQty + row.adminBlockQty > row.onHandQty) {
        const branch = data.locations.find((l) => l.id === row.locationId);
        const item = data.items.find((i) => i.id === row.itemId);
        fail(
          [
            branch?.name,
            item?.name,
            'Maintenance and blocked quantities exceed stock on hand.',
          ]
            .filter(Boolean)
            .join(' / '),
          ['inventory', idx]
        );
        break;
      }
    }

    const keys = new Set(data.inventory.map((r) => JSON.stringify([r.locationId, r.itemId])));
    if (
      data.inventory.length !== data.locations.length * data.items.length ||
      data.locations.some((l) =>
        data.items.some((i) => !keys.has(JSON.stringify([l.id, i.id])))
      )
    ) {
      fail('Every item needs one stock record for each branch.', ['inventory']);
    }
  });

export const upsertLocationSchema = z
  .object({
    id: safeIdSchema.optional(),
    code: textSchema.max(32),
    name: textSchema.max(200),
    badge: textSchema.max(100).default('Branch'),
    city: textSchema.max(120),
    phone: textSchema.max(40),
    email: z.email(),
    hours: textSchema.max(200),
    address: textSchema.max(500),
    timeZone: textSchema.max(80).default('Asia/Kolkata'),
    supportsPickup: z.boolean().default(true),
    supportsDelivery: z.boolean().default(true),
    active: z.boolean().default(true),
    sortOrder: nonNegativeIntSchema.optional(),
  })
  .refine((l) => l.supportsPickup || l.supportsDelivery, 'Select pickup or delivery.');

export const upsertCategorySchema = z.object({
  id: safeIdSchema.optional(),
  code: textSchema.max(32),
  name: textSchema.max(200),
  shortDesc: z.string().max(1000).default(''),
  image: optionalImageSchema.default(''),
  active: z.boolean().default(true),
  sortOrder: nonNegativeIntSchema.optional(),
});

const stockByLocationEntrySchema = z.union([
  nonNegativeIntSchema,
  z
    .object({
      onHandQty: nonNegativeIntSchema,
      maintenanceQty: nonNegativeIntSchema.default(0),
      adminBlockQty: nonNegativeIntSchema.default(0),
    })
    .refine(
      (s) => s.maintenanceQty + s.adminBlockQty <= s.onHandQty,
      'Maintenance and blocked quantities exceed stock on hand.'
    ),
]);

export const upsertItemSchema = z.object({
  id: safeIdSchema.optional(),
  code: textSchema.max(32),
  categoryId: textSchema,
  name: textSchema.max(200),
  shortDesc: z.string().max(1000).default(''),
  description: z.string().max(4000).default(''),
  material: z.string().max(400).default(''),
  image: optionalImageSchema.default(''),
  unit: z.enum(ITEM_UNITS),
  dailyRate: nonNegativeIntSchema,
  hourlyRate: nonNegativeIntSchema,
  popular: z.boolean().optional(),
  active: z.boolean().default(true),
  sortOrder: nonNegativeIntSchema.optional(),
  stockByLocation: z.record(z.string().min(1), stockByLocationEntrySchema).optional(),
});

const requestedItemLineSchema = z.object({
  itemId: textSchema,
  quantity: positiveIntSchema,
});

function validateUniqueItems(
  items: ReadonlyArray<{ itemId: string }>,
  ctx: z.RefinementCtx
): void {
  const seen = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    if (seen.has(items[i].itemId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['items', i, 'itemId'],
        message: 'Duplicate items are not allowed in the same request.',
      });
      return;
    }
    seen.add(items[i].itemId);
  }
}

function validateBookingWindowInput(
  data: {
    rentalMode: 'FULL_DAY' | 'TIMED';
    fromDate?: string;
    fromTime?: string;
    toDate?: string;
    toTime?: string;
    startAt?: string;
    endAt?: string;
  },
  ctx: z.RefinementCtx
): void {
  const hasIso = Boolean(data.startAt && data.endAt);
  const hasDates = Boolean(data.fromDate && data.toDate);
  if (!hasIso && !hasDates) {
    ctx.addIssue({
      code: 'custom',
      message: 'Provide either startAt/endAt or fromDate/toDate.',
    });
    return;
  }
  try {
    if (hasIso) {
      normalizeWindowFromIso(data.rentalMode, data.startAt as string, data.endAt as string);
    } else {
      normalizeBookingWindow(
        data.rentalMode,
        data.fromDate as string,
        data.fromTime,
        data.toDate as string,
        data.toTime
      );
    }
  } catch (err) {
    ctx.addIssue({
      code: 'custom',
      message: err instanceof Error ? err.message : 'Invalid rental window.',
    });
  }
}

const windowFields = {
  rentalMode: z.enum(RENTAL_MODES),
  fromDate: z.string().regex(DATE_REGEX, 'Use YYYY-MM-DD date format.').optional(),
  fromTime: z.string().regex(TIME_REGEX, 'Use HH:mm time format.').optional(),
  toDate: z.string().regex(DATE_REGEX, 'Use YYYY-MM-DD date format.').optional(),
  toTime: z.string().regex(TIME_REGEX, 'Use HH:mm time format.').optional(),
  startAt: z.iso.datetime({ offset: true }).optional(),
  endAt: z.iso.datetime({ offset: true }).optional(),
};

export const availabilityCheckSchema = z
  .object({
    locationId: textSchema,
    ...windowFields,
    items: z.array(requestedItemLineSchema).min(1, 'Select at least one item.').max(200),
    excludeBookingId: textSchema.optional(),
  })
  .superRefine((data, ctx) => {
    validateUniqueItems(data.items, ctx);
    validateBookingWindowInput(data, ctx);
  });

export const createBookingSchema = z
  .object({
    locationId: textSchema,
    ...windowFields,
    outboundMethod: z.enum(OUTBOUND_METHODS),
    returnMethod: z.enum(RETURN_METHODS),
    deliveryAddress: z.string().trim().max(1000).optional(),
    customerName: textSchema.max(200),
    customerPhone: phoneSchema,
    customerEmail: z.email().or(z.literal('')).optional(),
    customerNote: optionalTextSchema,
    items: z.array(requestedItemLineSchema).min(1, 'Select at least one item.').max(200),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .superRefine((data, ctx) => {
    validateUniqueItems(data.items, ctx);
    validateBookingWindowInput(data, ctx);
    if (data.outboundMethod === 'DELIVERY' && !data.deliveryAddress?.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['deliveryAddress'],
        message: 'Delivery address is required when venue delivery is selected.',
      });
    }
  });

export const bookingTransitionSchema = z
  .object({
    action: z.enum(BOOKING_ACTIONS),
    reason: z.string().trim().max(2000).optional(),
    note: z.string().trim().max(2000).optional(),
    actor: z.string().trim().min(1).max(200).optional(),
    items: z.array(requestedItemLineSchema).min(1).max(200).optional(),
  })
  .superRefine((data, ctx) => {
    if ((data.action === 'reject' || data.action === 'revise') && !data.reason?.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message:
          data.action === 'reject'
            ? 'A reason is required to reject a booking.'
            : 'A reason is required to revise a booking offer.',
      });
    }
    if (data.items) {
      if (data.action !== 'revise') {
        ctx.addIssue({
          code: 'custom',
          path: ['items'],
          message: 'Updated items can only be supplied with the revise action.',
        });
      } else {
        validateUniqueItems(data.items, ctx);
      }
    }
  });

export const inventoryAdjustSchema = z
  .object({
    locationId: textSchema,
    itemId: textSchema,
    onHandQty: nonNegativeIntSchema.optional(),
    maintenanceQty: nonNegativeIntSchema.optional(),
    adminBlockQty: nonNegativeIntSchema.optional(),
    onHandDelta: signedIntDeltaSchema.optional(),
    maintenanceDelta: signedIntDeltaSchema.optional(),
    adminBlockDelta: signedIntDeltaSchema.optional(),
    reason: textSchema.max(500),
    actor: z.string().trim().min(1).max(200).optional(),
  })
  .superRefine((data, ctx) => {
    const hasAny =
      data.onHandQty !== undefined ||
      data.maintenanceQty !== undefined ||
      data.adminBlockQty !== undefined ||
      data.onHandDelta !== undefined ||
      data.maintenanceDelta !== undefined ||
      data.adminBlockDelta !== undefined;
    if (!hasAny) {
      ctx.addIssue({
        code: 'custom',
        message: 'Provide at least one stock quantity or delta to adjust.',
      });
    }
    if (data.onHandQty !== undefined && data.onHandDelta !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Specify either onHandQty or onHandDelta, not both.',
      });
    }
    if (data.maintenanceQty !== undefined && data.maintenanceDelta !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Specify either maintenanceQty or maintenanceDelta, not both.',
      });
    }
    if (data.adminBlockQty !== undefined && data.adminBlockDelta !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Specify either adminBlockQty or adminBlockDelta, not both.',
      });
    }
  });

export type InventoryAdjustInput = z.infer<typeof inventoryAdjustSchema>;

export function applyInventoryAdjustment(
  current: { onHandQty: number; maintenanceQty: number; adminBlockQty: number },
  input: InventoryAdjustInput
):
  | {
      ok: true;
      next: { onHandQty: number; maintenanceQty: number; adminBlockQty: number };
      deltas: { onHandDelta: number; maintenanceDelta: number; adminBlockDelta: number };
    }
  | { ok: false; error: string } {
  const nextOnHand =
    input.onHandQty !== undefined
      ? input.onHandQty
      : current.onHandQty + (input.onHandDelta ?? 0);
  const nextMaintenance =
    input.maintenanceQty !== undefined
      ? input.maintenanceQty
      : current.maintenanceQty + (input.maintenanceDelta ?? 0);
  const nextAdminBlock =
    input.adminBlockQty !== undefined
      ? input.adminBlockQty
      : current.adminBlockQty + (input.adminBlockDelta ?? 0);

  if (nextOnHand < 0 || nextMaintenance < 0 || nextAdminBlock < 0) {
    return { ok: false, error: 'Stock quantities cannot be negative.' };
  }
  if (nextMaintenance + nextAdminBlock > nextOnHand) {
    return {
      ok: false,
      error: 'Maintenance and blocked quantities exceed stock on hand.',
    };
  }
  return {
    ok: true,
    next: {
      onHandQty: nextOnHand,
      maintenanceQty: nextMaintenance,
      adminBlockQty: nextAdminBlock,
    },
    deltas: {
      onHandDelta: nextOnHand - current.onHandQty,
      maintenanceDelta: nextMaintenance - current.maintenanceQty,
      adminBlockDelta: nextAdminBlock - current.adminBlockQty,
    },
  };
}

export const inventoryTransferSchema = z
  .object({
    fromLocationId: textSchema,
    toLocationId: textSchema,
    itemId: textSchema,
    quantity: positiveIntSchema,
    reason: textSchema.max(500),
    actor: z.string().trim().min(1).max(200).optional(),
  })
  .refine(
    (data) => data.fromLocationId !== data.toLocationId,
    'Source and destination branches must be different.'
  );

export const createMaintenanceSchema = z.object({
  locationId: textSchema,
  itemId: textSchema,
  quantity: positiveIntSchema,
  issueType: z.enum(ISSUE_TYPES),
  description: textSchema.max(2000),
  reportedBy: textSchema.max(200),
  expectedCompletion: textSchema.max(100),
});

export const updateMaintenanceStatusSchema = z.object({
  status: z.enum(MAINTENANCE_STATUSES),
  releaseBlock: z.boolean().optional(),
  actor: z.string().trim().min(1).max(200).optional(),
});

export const STAFF_ROLES = [
  'SUPER_ADMIN',
  'LOCATION_MANAGER',
  'OPERATIONS_STAFF',
  'MAINTENANCE_STAFF',
] as const;

export const loginSchema = z.object({
  email: z.email('Enter a valid email address.').transform((val) => val.trim().toLowerCase()),
  password: z.string().min(1, 'Enter your password.').max(256),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.').max(256),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters long.')
    .max(256, 'New password is too long.'),
});

export const createStaffUserSchema = z
  .object({
    email: z.email('Enter a valid email address.').transform((val) => val.trim().toLowerCase()),
    name: textSchema.max(200),
    role: z.enum(STAFF_ROLES),
    locationId: safeIdSchema.nullable().optional(),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long.')
      .max(256, 'Password is too long.'),
    active: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.role !== 'SUPER_ADMIN' && !data.locationId) {
      ctx.addIssue({
        code: 'custom',
        path: ['locationId'],
        message: 'Assign a branch for non-Super Admin staff accounts.',
      });
    }
  });

export function formatZodIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'Validation failed.';
  const path = issue.path.join(' / ');
  return [path, issue.message].filter(Boolean).join(' - ');
}
