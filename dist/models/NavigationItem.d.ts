import mongoose, { Document, Model } from 'mongoose';
export interface IDropdownItem {
    label: string;
    url: string;
    icon?: string;
    target?: string;
}
export interface INavigationItem extends Document {
    orgId: mongoose.Types.ObjectId;
    label: string;
    type: string;
    url?: string;
    icon?: string;
    position: string;
    dropdownItems: IDropdownItem[];
    target: string;
    cssClasses?: string;
    visible: boolean;
    orderIndex: number;
    createdAt: Date;
    updatedAt: Date;
}
export declare const NavigationItemModel: Model<INavigationItem>;
//# sourceMappingURL=NavigationItem.d.ts.map