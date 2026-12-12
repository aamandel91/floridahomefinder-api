import { Schema, type InferSchemaType } from 'mongoose';
/**
 * One curated subdivision / community chip for the search-area picker.
 * Admin can later edit label / raw[] / hidden without re-running OpenAI.
 *
 * `clubId` is the parent club for the public /{city}/{club}/{subdivision}
 * hierarchy. The curation rebuild preserves it (matched by label) so a
 * rebuild does not orphan authored subdivisions.
 */
declare const MlsSubdivisionGroupSchema: Schema<any, import("mongoose").Model<any, any, any, any, any, any>, {}, {}, {}, {}, {
    timestamps: true;
    collection: string;
}, {
    confidence: "manual" | "rule" | "llm" | "reviewed";
    label: string;
    raw: string[];
    hidden: boolean;
    activeCount: number;
    cities: string[];
    rawRules: import("mongoose").Types.DocumentArray<{
        op: "contains";
        value?: string;
    }, import("mongoose").Types.Subdocument<import("bson").ObjectId, any, {
        op: "contains";
        value?: string;
    }> & {
        op: "contains";
        value?: string;
    }>;
    updatedBy?: string;
    definitionType?: "map" | "rules";
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<{
    confidence: "manual" | "rule" | "llm" | "reviewed";
    label: string;
    raw: string[];
    hidden: boolean;
    activeCount: number;
    cities: string[];
    rawRules: import("mongoose").Types.DocumentArray<{
        op: "contains";
        value?: string;
    }, import("mongoose").Types.Subdocument<import("bson").ObjectId, any, {
        op: "contains";
        value?: string;
    }> & {
        op: "contains";
        value?: string;
    }>;
    updatedBy?: string;
    definitionType?: "map" | "rules";
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps>, {}, import("mongoose").MergeType<import("mongoose").DefaultSchemaOptions, {
    timestamps: true;
    collection: string;
}>> & import("mongoose").FlatRecord<{
    confidence: "manual" | "rule" | "llm" | "reviewed";
    label: string;
    raw: string[];
    hidden: boolean;
    activeCount: number;
    cities: string[];
    rawRules: import("mongoose").Types.DocumentArray<{
        op: "contains";
        value?: string;
    }, import("mongoose").Types.Subdocument<import("bson").ObjectId, any, {
        op: "contains";
        value?: string;
    }> & {
        op: "contains";
        value?: string;
    }>;
    updatedBy?: string;
    definitionType?: "map" | "rules";
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps> & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}>;
export type MlsSubdivisionGroupDoc = InferSchemaType<typeof MlsSubdivisionGroupSchema> & {
    _id: {
        toString(): string;
    };
};
export declare const MlsSubdivisionGroupModel: import("mongoose").Model<{
    confidence: "manual" | "rule" | "llm" | "reviewed";
    label: string;
    raw: string[];
    hidden: boolean;
    activeCount: number;
    cities: string[];
    rawRules: import("mongoose").Types.DocumentArray<{
        op: "contains";
        value?: string;
    }, import("mongoose").Types.Subdocument<import("bson").ObjectId, any, {
        op: "contains";
        value?: string;
    }> & {
        op: "contains";
        value?: string;
    }>;
    updatedBy?: string;
    definitionType?: "map" | "rules";
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps, {}, {}, {}, import("mongoose").Document<unknown, {}, {
    confidence: "manual" | "rule" | "llm" | "reviewed";
    label: string;
    raw: string[];
    hidden: boolean;
    activeCount: number;
    cities: string[];
    rawRules: import("mongoose").Types.DocumentArray<{
        op: "contains";
        value?: string;
    }, import("mongoose").Types.Subdocument<import("bson").ObjectId, any, {
        op: "contains";
        value?: string;
    }> & {
        op: "contains";
        value?: string;
    }>;
    updatedBy?: string;
    definitionType?: "map" | "rules";
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps, {}, {
    timestamps: true;
    collection: string;
}> & {
    confidence: "manual" | "rule" | "llm" | "reviewed";
    label: string;
    raw: string[];
    hidden: boolean;
    activeCount: number;
    cities: string[];
    rawRules: import("mongoose").Types.DocumentArray<{
        op: "contains";
        value?: string;
    }, import("mongoose").Types.Subdocument<import("bson").ObjectId, any, {
        op: "contains";
        value?: string;
    }> & {
        op: "contains";
        value?: string;
    }>;
    updatedBy?: string;
    definitionType?: "map" | "rules";
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, Schema<any, import("mongoose").Model<any, any, any, any, any, any>, {}, {}, {}, {}, {
    timestamps: true;
    collection: string;
}, {
    confidence: "manual" | "rule" | "llm" | "reviewed";
    label: string;
    raw: string[];
    hidden: boolean;
    activeCount: number;
    cities: string[];
    rawRules: import("mongoose").Types.DocumentArray<{
        op: "contains";
        value?: string;
    }, import("mongoose").Types.Subdocument<import("bson").ObjectId, any, {
        op: "contains";
        value?: string;
    }> & {
        op: "contains";
        value?: string;
    }>;
    updatedBy?: string;
    definitionType?: "map" | "rules";
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<{
    confidence: "manual" | "rule" | "llm" | "reviewed";
    label: string;
    raw: string[];
    hidden: boolean;
    activeCount: number;
    cities: string[];
    rawRules: import("mongoose").Types.DocumentArray<{
        op: "contains";
        value?: string;
    }, import("mongoose").Types.Subdocument<import("bson").ObjectId, any, {
        op: "contains";
        value?: string;
    }> & {
        op: "contains";
        value?: string;
    }>;
    updatedBy?: string;
    definitionType?: "map" | "rules";
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps>, {}, import("mongoose").MergeType<import("mongoose").DefaultSchemaOptions, {
    timestamps: true;
    collection: string;
}>> & import("mongoose").FlatRecord<{
    confidence: "manual" | "rule" | "llm" | "reviewed";
    label: string;
    raw: string[];
    hidden: boolean;
    activeCount: number;
    cities: string[];
    rawRules: import("mongoose").Types.DocumentArray<{
        op: "contains";
        value?: string;
    }, import("mongoose").Types.Subdocument<import("bson").ObjectId, any, {
        op: "contains";
        value?: string;
    }> & {
        op: "contains";
        value?: string;
    }>;
    updatedBy?: string;
    definitionType?: "map" | "rules";
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps> & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}>>;
export {};
//# sourceMappingURL=MlsSubdivisionGroup.d.ts.map