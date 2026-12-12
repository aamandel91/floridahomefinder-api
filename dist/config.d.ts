import { OAuthProviders, SocialProvider, UserRole } from './constants.js';
import { BossEventPerson, BossEventsCreateRequest, CustomBossField } from './services/boss.js';
import { ConnectionOptions } from '@nats-io/transport-node';
import { StringValue } from 'ms';
export type JwtSettings = {
    privateKey: string;
    publicKey: string;
    issuer: string;
    expire: StringValue;
};
declare const otpMessageTypes: readonly ["link", "code", "link_and_code"];
export type OtpMessageType = (typeof otpMessageTypes)[number];
export interface AppConfig {
    env: string;
    db: {
        uri: string;
    };
    nats: {
        enabled: boolean;
        options: ConnectionOptions;
        worker: {
            consumer_stream: string;
            consumer_name: string;
        };
        creds: string;
    };
    logtail: {
        token: string;
    };
    auth: {
        agents_signature_salt: string;
        jwt: JwtSettings;
        oauth: {
            [key in OAuthProviders]: {
                client_id: string;
                client_secret: string;
                redirect_uri: string;
                scopes: string;
            };
        };
        social: {
            [key in SocialProvider]: {
                client_id: string;
                client_secret: string;
                redirect_uri: string;
                scopes: string;
            };
        };
        otp: {
            resend_ttl_ms: number;
            ttl_ms: number;
            uri: string;
            message: string;
            message_type: OtpMessageType;
            debug_expose_code: boolean;
        };
        emailtoken: {
            enabled: boolean;
            expire: StringValue;
            auto_otp: boolean;
        };
        roleOverrides?: {
            [role in UserRole]?: {
                jwt?: Partial<JwtSettings>;
            };
        };
    };
    app: {
        settings: string | undefined;
        env: string;
        loglevel: string;
        disable_persistence: boolean;
        port: string | number;
        stats_top_n: number;
        useSwagger: boolean;
        cors: {
            validDomains: [string, ...string[]];
        };
    };
    cache: {
        neighborhoodsranking: {
            ttl_ms: number;
        };
        statswidget: {
            ttl_ms: number;
        };
        autosuggest_locations: {
            ttl_ms: number;
        };
        listingscount: {
            ttl_ms: number;
        };
        listingssearch: {
            ttl_ms: number;
        };
    };
    repliers: {
        api_key: string;
        api_key_extra: string;
        historical_data_key: string;
        base_url: string;
        timeout_ms: number;
        proxy_xff: boolean;
        clients: {
            defaultAgentId: number;
            unauthenticatedClientId: number;
            defaultAgentEmail?: string | undefined;
        };
        autosuggest: {
            max_results: number;
            max_results_default: number;
            lat: string;
            long: string;
            radius: number;
            provider: 'mapbox' | 'googlemaps';
        };
        limit: number;
        interval: number;
        estimatesNotificationSettings?: {
            sendEmailNow?: boolean | undefined;
            sendEmailMonthly?: boolean | undefined;
        };
    };
    boss: {
        enabled: boolean;
        base_url: string;
        timeout_ms: number;
        username: string;
        password: string;
        system: string;
        system_key: string;
        webhook: {
            enabled: boolean;
            base_url: string;
            use_ngrok: boolean;
            client_tags: string;
        };
        custom_AVM_field?: CustomBossField | undefined;
    };
    ngrok: {
        authtoken: string;
    };
    eventsCollection: {
        defaultEventFields: Partial<BossEventsCreateRequest>;
        defaultPersonFields: Partial<BossEventPerson>;
        defaultBoardId: string;
        urlHost?: string | undefined;
        propertyUrl: string;
        clientUrl: string;
        estimateUrl: string;
        savedSearchUrl?: string;
        customFieldsStrategy?: string | undefined;
        reportClientViewEstimate?: boolean | undefined;
    };
    mapbox: {
        access_token: string;
        base_url: string;
        timeout_ms: number;
        autosuggest: {
            country: string;
            language: string;
            limit: number;
            types: string;
            region_code: string | undefined;
            max_distance: number;
            jaro_winkler_distance: number;
        };
    };
    settings: {
        max_estimate_id: number;
        scrubbing_ref_board_id: number;
        scrubbing_duplicates_enabled: boolean;
        scrubbing_board_ids: number[];
        scrubbing_force_display_public_yes: boolean;
        defaults: {
            boardId: number[];
            locations_boardId: number;
        };
        locations: {
            drop_coordinates: boolean;
            allow_all_areas: boolean;
            allowed_areas: string[];
            boardId: number;
            active_count_limit: number;
        };
        hide_unavailable_listings_statuses: string[];
        hide_unavailable_listings_http_code: number;
        validationVersion?: string | undefined;
        extended_property_details: boolean;
    };
    xff: {
        ssr_token: string;
        ssg_token: string;
        ssr_ipaddr_offset: number;
    };
    smtp: {
        enabled: boolean;
        app_password: string;
        user: string;
    };
    sendgrid: {
        enabled: boolean;
        api_key: string;
        notifications_from_email: string;
        inbound_reply_domain: string;
        fallback_agent_email: string;
        inbound_signing_secret: string;
    };
    googlemaps: {
        base_url: string;
        key: string;
        timeout_ms: number;
        country: string;
        language: string;
    };
    elasticsearch: {
        url: string;
        apiKey: string;
    };
    cron: {
        secret: string;
        savedSearchDigest: {
            /** When true, schedule runs inside the web process (same Render service). */
            enabled: boolean;
            /** Standard 5-field cron expression. */
            schedule: string;
            /** IANA timezone for the schedule (e.g. America/New_York). */
            timezone: string;
            /** Max digests processed per run (1–100). */
            limit: number;
        };
        leadTagSweep: {
            /** When true, the 30-day rule-tag expiry sweep runs in-process. */
            enabled: boolean;
            schedule: string;
            timezone: string;
            /** Max expired tags removed per run. */
            limit: number;
        };
        homeValueUpdates: {
            /** When true, biweekly home-value emails run in-process. */
            enabled: boolean;
            schedule: string;
            timezone: string;
            /** Max subscriptions processed per run. */
            limit: number;
        };
    };
    unsubscribe: {
        hmac_secret: string;
    };
    listingAlerts: {
        /**
         * Publicly-reachable URL Repliers will POST webhook events to.
         * e.g. https://api.floridacountryclubhomes.com/webhooks/repliers
         * Set LISTING_ALERTS_WEBHOOK_TARGET_URL in production.
         */
        webhook_target_url: string;
    };
    suresend: {
        apiToken: string;
        systemId: string;
        /** Pipeline stage for new website leads (SureSend `stage` field). */
        defaultLeadStage: string;
        /** Optional UUID; when unset, resolved from tenant fallbackAgentEmail via list users. */
        defaultAssignedUserId: string;
        /** Optional buyer-drip automation UUID — enroll after tags when set. */
        leadAutomationId: string;
    };
}
declare const _default: AppConfig;
export default _default;
//# sourceMappingURL=config.d.ts.map