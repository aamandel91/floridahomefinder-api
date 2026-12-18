import { NavigationItemModel } from '../models/NavigationItem.js'
import type {
  NavigationItem,
  CreateNavigationItemInput,
  UpdateNavigationItemInput,
  NavigationFilters,
  DropdownItem,
} from '../types/navigation.js'

function toObjectId(id: bigint | string): string {
  return String(id)
}

export class NavigationRepository {
  async createItem(
    orgId: bigint,
    input: CreateNavigationItemInput,
  ): Promise<NavigationItem> {
    const item = await NavigationItemModel.create({
      orgId: toObjectId(orgId),
      label: input.label,
      type: input.type,
      url: input.url || undefined,
      icon: input.icon || undefined,
      position: input.position,
      dropdownItems: input.dropdown_items || [],
      target: input.target || '_self',
      cssClasses: input.css_classes || undefined,
      visible: input.visible !== undefined ? input.visible : true,
      orderIndex: input.order_index || 0,
    })
    return this.formatItem(item.toObject() as unknown as Record<string, unknown>)
  }

  async updateItem(
    orgId: bigint,
    id: bigint,
    input: UpdateNavigationItemInput,
  ): Promise<NavigationItem> {
    const updateData: Record<string, unknown> = {}

    if (input.label !== undefined) updateData.label = input.label
    if (input.type !== undefined) updateData.type = input.type
    if (input.url !== undefined) updateData.url = input.url
    if (input.icon !== undefined) updateData.icon = input.icon
    if (input.position !== undefined) updateData.position = input.position
    if (input.dropdown_items !== undefined)
      updateData.dropdownItems = input.dropdown_items
    if (input.target !== undefined) updateData.target = input.target
    if (input.css_classes !== undefined) updateData.cssClasses = input.css_classes
    if (input.visible !== undefined) updateData.visible = input.visible
    if (input.order_index !== undefined) updateData.orderIndex = input.order_index

    const item = await NavigationItemModel.findOneAndUpdate(
      { _id: toObjectId(id), orgId: toObjectId(orgId) },
      updateData,
      { returnDocument: 'after' },
    ).lean()

    return this.formatItem(item!)
  }

  async getItemById(orgId: bigint, id: bigint): Promise<NavigationItem | null> {
    const item = await NavigationItemModel.findOne({
      _id: toObjectId(id),
      orgId: toObjectId(orgId),
    }).lean()
    return item ? this.formatItem(item) : null
  }

  async getItems(
    orgId: bigint,
    filters: NavigationFilters = {},
  ): Promise<NavigationItem[]> {
    const query: Record<string, unknown> = { orgId: toObjectId(orgId) }

    if (filters.position) {
      query.position = filters.position
    }

    if (filters.visible !== undefined) {
      query.visible = filters.visible
    }

    const items = await NavigationItemModel.find(query)
      .sort({ orderIndex: 1 })
      .lean()

    return items.map((item) => this.formatItem(item))
  }

  async deleteItem(orgId: bigint, id: bigint): Promise<boolean> {
    const result = await NavigationItemModel.deleteOne({
      _id: toObjectId(id),
      orgId: toObjectId(orgId),
    })
    return result.deletedCount > 0
  }

  async reorderItems(orgId: bigint, itemIds: bigint[]): Promise<void> {
    await Promise.all(
      itemIds.map((itemId, index) =>
        NavigationItemModel.updateOne(
          { _id: toObjectId(itemId), orgId: toObjectId(orgId) },
          { orderIndex: index },
        ),
      ),
    )
  }

  private formatItem(lean: object): NavigationItem {
    const item = lean as Record<string, unknown>
    const id = item._id ?? item.id
    return {
      id: BigInt(String(id)),
      org_id: BigInt(String(item.orgId)),
      label: item.label as string,
      type: item.type as string,
      url: (item.url as string) ?? null,
      icon: (item.icon as string) ?? null,
      position: item.position as string,
      dropdown_items: (item.dropdownItems as DropdownItem[]) ?? [],
      target: item.target as string,
      css_classes: (item.cssClasses as string) ?? null,
      visible: item.visible as boolean,
      order_index: item.orderIndex as number,
      created_at: new Date(item.createdAt as Date),
      updated_at: new Date(item.updatedAt as Date),
    }
  }
}
