import { CategoryInput, CategoryPatch, ItemInput, ItemModifierGroups, ItemPatch, ModifierGroupInput, ModifierInput, OutletItemOverride, PhotoUploadRequest, SetPhoto, StockUpdate, Uuid, z } from '@airtribe/contracts';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { brandOutletIds, getOutlet, OUTLET_ROLES } from '../outlets/outlets.public.js';
import { AccessRule, BRAND_ROLES, ctx, db, DomainError, emit, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { readMenu, requireOwn } from './menu.js';
import { checkPhotoUrl, photoUploadToken } from './photos.js';
import { categories, itemModifierGroups, items, modifierGroups, modifiers, outletItems, outletModifiers } from './schema.js';

const Id = new Zod(Uuid);
const menuChanged = async (outletIds?: string[]) => emit('menu.updated', ctx()!.brandId!, { outletIds: outletIds ?? (await brandOutletIds()) });
const toCategory = (c: typeof categories.$inferSelect) => ({ id: c.id, name: c.name, sort: c.sort });
const toItem = ({ brandId: _b, archivedAt: _a, updatedAt: _u, ...i }: typeof items.$inferSelect, groupIds: string[]) => ({ ...i, modifierGroupIds: groupIds });

/** Brand catalogue (LLD 4.3, T14). Every change drops the cached menus of the brand's outlets. */
@Controller('v1/admin')
@AccessRule({ brand: 'token', auth: 'staff', roles: BRAND_ROLES, limit: 'admin' })
export class AdminCatalogueController {
  @Get('categories')
  async categories() {
    const rows = await db().select().from(categories).where(isNull(categories.archivedAt)).orderBy(asc(categories.sort), asc(categories.name));
    return { items: rows.map(toCategory), nextCursor: null };
  }

  @Post('categories')
  @HttpCode(201)
  async addCategory(@Req() req: PipelineRequest, @Body(new Zod(CategoryInput)) body: z.infer<typeof CategoryInput>) {
    const [c] = await db().insert(categories).values({ id: uuidv7(), brandId: req.brandId!, ...body }).returning();
    await menuChanged();
    return toCategory(c!);
  }

  @Patch('categories/:categoryId')
  async patchCategory(@Param('categoryId', Id) id: string, @Body(new Zod(CategoryPatch)) body: z.infer<typeof CategoryPatch>) {
    const [c] = await db().update(categories).set({ ...body, updatedAt: new Date() }).where(and(eq(categories.id, id), isNull(categories.archivedAt))).returning();
    if (!c) throw new DomainError('NOT_FOUND', 'Category not found');
    await menuChanged();
    return toCategory(c);
  }

  @Delete('categories/:categoryId')
  @HttpCode(204)
  async archiveCategory(@Param('categoryId', Id) id: string) {
    const [c] = await db().update(categories).set({ archivedAt: new Date() }).where(and(eq(categories.id, id), isNull(categories.archivedAt))).returning();
    if (!c) throw new DomainError('NOT_FOUND', 'Category not found');
    await menuChanged();
  }

  @Get('items')
  async items() {
    const [rows, links] = await Promise.all([
      db().select().from(items).where(isNull(items.archivedAt)).orderBy(asc(items.sort), asc(items.name)),
      db().select().from(itemModifierGroups).orderBy(asc(itemModifierGroups.sort)),
    ]);
    return { items: rows.map((i) => toItem(i, links.filter((l) => l.itemId === i.id).map((l) => l.groupId))), nextCursor: null };
  }

  @Post('items')
  @HttpCode(201)
  async addItem(@Req() req: PipelineRequest, @Body(new Zod(ItemInput)) body: z.infer<typeof ItemInput>) {
    if (body.categoryId) await requireOwn(categories, [body.categoryId]);
    const [i] = await db().insert(items).values({ id: uuidv7(), brandId: req.brandId!, ...body }).returning();
    await menuChanged();
    return toItem(i!, []);
  }

  @Patch('items/:itemId')
  async patchItem(@Param('itemId', Id) id: string, @Body(new Zod(ItemPatch)) body: z.infer<typeof ItemPatch>) {
    if (body.categoryId) await requireOwn(categories, [body.categoryId]);
    const [i] = await db().update(items).set({ ...body, updatedAt: new Date() }).where(and(eq(items.id, id), isNull(items.archivedAt))).returning();
    if (!i) throw new DomainError('NOT_FOUND', 'Item not found');
    const links = await db().select().from(itemModifierGroups).where(eq(itemModifierGroups.itemId, id)).orderBy(asc(itemModifierGroups.sort));
    await menuChanged();
    return toItem(i, links.map((l) => l.groupId));
  }

  @Delete('items/:itemId')
  @HttpCode(204)
  async archiveItem(@Param('itemId', Id) id: string) {
    const [i] = await db().update(items).set({ archivedAt: new Date() }).where(and(eq(items.id, id), isNull(items.archivedAt))).returning();
    if (!i) throw new DomainError('NOT_FOUND', 'Item not found');
    await menuChanged();
  }

  @Post('items/:itemId/photo-upload')
  @HttpCode(200)
  async photoUpload(@Req() req: PipelineRequest, @Param('itemId', Id) id: string, @Body(new Zod(PhotoUploadRequest)) body: z.infer<typeof PhotoUploadRequest>) {
    await requireOwn(items, [id]);
    return photoUploadToken(req.brandId!, id, body.contentType);
  }

  @Put('items/:itemId/photo')
  async setPhoto(@Req() req: PipelineRequest, @Param('itemId', Id) id: string, @Body(new Zod(SetPhoto)) body: z.infer<typeof SetPhoto>) {
    const photoKey = body.url ? checkPhotoUrl(req.brandId!, id, body.url) : null;
    const [i] = await db().update(items).set({ photoKey, updatedAt: new Date() }).where(and(eq(items.id, id), isNull(items.archivedAt))).returning();
    if (!i) throw new DomainError('NOT_FOUND', 'Item not found');
    const links = await db().select().from(itemModifierGroups).where(eq(itemModifierGroups.itemId, id)).orderBy(asc(itemModifierGroups.sort));
    await menuChanged();
    return toItem(i, links.map((l) => l.groupId));
  }

  @Put('items/:itemId/modifier-groups')
  async setGroups(@Req() req: PipelineRequest, @Param('itemId', Id) id: string, @Body(new Zod(ItemModifierGroups)) body: z.infer<typeof ItemModifierGroups>) {
    await requireOwn(items, [id]);
    await requireOwn(modifierGroups, body.groupIds);
    await db().delete(itemModifierGroups).where(eq(itemModifierGroups.itemId, id));
    if (body.groupIds.length) await db().insert(itemModifierGroups).values(body.groupIds.map((groupId, sort) => ({ itemId: id, groupId, sort, brandId: req.brandId! })));
    await menuChanged();
    return body;
  }

  @Get('modifier-groups')
  async groups() {
    const rows = await db().select().from(modifierGroups).orderBy(asc(modifierGroups.name));
    return { items: rows.map(({ brandId: _b, ...g }) => g), nextCursor: null };
  }

  @Post('modifier-groups')
  @HttpCode(201)
  async addGroup(@Req() req: PipelineRequest, @Body(new Zod(ModifierGroupInput)) body: z.infer<typeof ModifierGroupInput>) {
    const [{ brandId: _b, ...g }] = (await db().insert(modifierGroups).values({ id: uuidv7(), brandId: req.brandId!, ...body }).returning()) as [typeof modifierGroups.$inferSelect];
    return g;
  }

  @Post('modifiers')
  @HttpCode(201)
  async addModifier(@Req() req: PipelineRequest, @Body(new Zod(ModifierInput)) body: z.infer<typeof ModifierInput>) {
    await requireOwn(modifierGroups, [body.groupId]);
    const [{ brandId: _b, ...m }] = (await db().insert(modifiers).values({ id: uuidv7(), brandId: req.brandId!, ...body }).returning()) as [typeof modifiers.$inferSelect];
    await menuChanged();
    return m;
  }

  @Put('outlets/:outletId/items/:itemId')
  async override(@Req() req: PipelineRequest, @Param('outletId', Id) outletId: string, @Param('itemId', Id) itemId: string, @Body(new Zod(OutletItemOverride)) body: z.infer<typeof OutletItemOverride>) {
    await getOutlet(outletId);
    await requireOwn(items, [itemId]);
    await db().insert(outletItems).values({ outletId, itemId, brandId: req.brandId!, ...body })
      .onConflictDoUpdate({ target: [outletItems.outletId, outletItems.itemId], set: body });
    await menuChanged([outletId]);
    return body;
  }
}

/** Outlet console stock toggles (LLD 5.7). */
@Controller('v1/outlet/:outletId')
@AccessRule({ brand: 'token', auth: 'staff', roles: OUTLET_ROLES, limit: 'admin' })
export class OutletStockController {
  /** The outlet's menu with stock flags, for the console's stock toggles (the store route needs the brand's host). */
  @Get('menu')
  async menu(@Param('outletId', Id) outletId: string) {
    await getOutlet(outletId);
    return (await readMenu(outletId)).menu;
  }

  @Patch('stock')
  async stock(@Req() req: PipelineRequest, @Param('outletId', Id) outletId: string, @Body(new Zod(StockUpdate)) body: z.infer<typeof StockUpdate>) {
    await getOutlet(outletId);
    await requireOwn(items, body.items.map((i) => i.itemId));
    await requireOwn(modifiers, body.modifiers.map((m) => m.modifierId));
    for (const i of body.items) {
      const until = i.outOfStockUntil ? new Date(i.outOfStockUntil) : null;
      await db().insert(outletItems).values({ outletId, itemId: i.itemId, brandId: req.brandId!, outOfStockUntil: until })
        .onConflictDoUpdate({ target: [outletItems.outletId, outletItems.itemId], set: { outOfStockUntil: until } });
    }
    for (const m of body.modifiers) {
      const until = m.outOfStockUntil ? new Date(m.outOfStockUntil) : null;
      await db().insert(outletModifiers).values({ outletId, modifierId: m.modifierId, brandId: req.brandId!, outOfStockUntil: until })
        .onConflictDoUpdate({ target: [outletModifiers.outletId, outletModifiers.modifierId], set: { outOfStockUntil: until } });
    }
    await emit('stock.changed', outletId, { outletIds: [outletId] });
    return body;
  }
}

@Controller('v1/store/outlets/:outletId')
@AccessRule({ brand: 'host', auth: 'none', limit: 'store' })
export class StoreMenuController {
  @Get('menu')
  async menu(@Req() req: PipelineRequest, @Param('outletId', Id) outletId: string, @Res({ passthrough: true }) res: Response) {
    const { menu, etag } = await readMenu(outletId);
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache');
    if (req.header('if-none-match') === etag) { res.status(304); return; }
    return menu;
  }
}
