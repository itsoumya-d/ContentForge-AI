import { createHash, randomUUID } from "node:crypto";

export type DealStage = "lead" | "qualified" | "proposal" | "negotiation" | "closed_won" | "closed_lost";

export interface CommercialDeal {
    id: string;
    clientName: string;
    stage: DealStage;
    estimatedValueUsd: number;
    probability: number; // 0.0 to 1.0
    closeDate: string;
}

export interface CapitalDeployment {
    assetId: string;
    assetClass: string;
    investedAmountUsd: number;
    currentValuationUsd: number;
    targetIrrPct: number;
}

export interface DeliveryMilestone {
    milestoneId: string;
    description: string;
    targetDate: string;
    completed: boolean;
}

export interface EnterpriseReportingInput {
    reportTitle: string;
    reportingPeriod: string;
    capitalInvestments?: CapitalDeployment[];
    commercialDeals?: CommercialDeal[];
    deliveryMilestones?: DeliveryMilestone[];
    notes?: string;
}

export interface InvestorReportSummary {
    reportId: string;
    reportTitle: string;
    reportingPeriod: string;
    totalCapitalInvestedUsd: number;
    totalPortfolioValuationUsd: number;
    netUnrealizedGainUsd: number;
    weightedAverageIrrPct: number;
    totalPipelineValueUsd: number;
    weightedPipelineValueUsd: number;
    milestoneCompletionRatePct: number;
    generatedAt: string;
    auditChecksum: string;
}

export type PipelineErrorCode =
    | "EMPTY_INPUT"
    | "MALFORMED_PAYLOAD"
    | "INVALID_FINANCIAL_VALUE"
    | "SCHEMA_VIOLATION"
    | "PIPELINE_DEPENDENCY_ERROR";

export class ReportingPipelineError extends Error {
    constructor(public code: PipelineErrorCode, message: string) {
        super(`[${code}] ${message}`);
        this.name = "ReportingPipelineError";
    }
}

export function computeAuditChecksum(payload: unknown): string {
    const canonical = typeof payload === "string" ? payload : JSON.stringify(payload);
    return createHash("sha256").update(canonical).digest("hex");
}

export class EnterpriseReportingPipeline {
    public static validateDeal(deal: CommercialDeal): void {
        if (!deal || typeof deal !== "object") {
            throw new ReportingPipelineError("MALFORMED_PAYLOAD", "Commercial deal must be a valid object");
        }
        if (!deal.id || !deal.clientName || !deal.stage) {
            throw new ReportingPipelineError("SCHEMA_VIOLATION", "Commercial deal missing mandatory identifier or client fields");
        }
        if (typeof deal.estimatedValueUsd !== "number" || isNaN(deal.estimatedValueUsd) || deal.estimatedValueUsd < 0) {
            throw new ReportingPipelineError("INVALID_FINANCIAL_VALUE", `Invalid estimated deal value: ${deal.estimatedValueUsd}`);
        }
        if (typeof deal.probability !== "number" || isNaN(deal.probability) || deal.probability < 0 || deal.probability > 1.0) {
            throw new ReportingPipelineError("INVALID_FINANCIAL_VALUE", `Deal probability must be between 0.0 and 1.0: ${deal.probability}`);
        }
    }

    public static validateCapital(asset: CapitalDeployment): void {
        if (!asset || typeof asset !== "object") {
            throw new ReportingPipelineError("MALFORMED_PAYLOAD", "Capital deployment record must be a valid object");
        }
        if (!asset.assetId || !asset.assetClass) {
            throw new ReportingPipelineError("SCHEMA_VIOLATION", "Capital deployment record missing assetId or assetClass");
        }
        if (typeof asset.investedAmountUsd !== "number" || isNaN(asset.investedAmountUsd) || asset.investedAmountUsd < 0) {
            throw new ReportingPipelineError("INVALID_FINANCIAL_VALUE", `Invalid invested amount: ${asset.investedAmountUsd}`);
        }
        if (typeof asset.currentValuationUsd !== "number" || isNaN(asset.currentValuationUsd) || asset.currentValuationUsd < 0) {
            throw new ReportingPipelineError("INVALID_FINANCIAL_VALUE", `Invalid valuation amount: ${asset.currentValuationUsd}`);
        }
    }

    public static generateInvestorReport(input: EnterpriseReportingInput): InvestorReportSummary {
        if (!input || typeof input !== "object") {
            throw new ReportingPipelineError("EMPTY_INPUT", "Reporting input cannot be null or undefined");
        }
        const title = (input.reportTitle || "").trim();
        const period = (input.reportingPeriod || "").trim();
        if (!title || !period) {
            throw new ReportingPipelineError("EMPTY_INPUT", "Report title and reporting period are required");
        }

        const capitalList = input.capitalInvestments || [];
        const dealList = input.commercialDeals || [];
        const milestoneList = input.deliveryMilestones || [];

        // Validate all capital deployments
        let totalInvested = 0;
        let totalValuation = 0;
        let weightedIrrNumerator = 0;

        for (const cap of capitalList) {
            this.validateCapital(cap);
            totalInvested += cap.investedAmountUsd;
            totalValuation += cap.currentValuationUsd;
            weightedIrrNumerator += cap.investedAmountUsd * (cap.targetIrrPct || 0);
        }

        const weightedAverageIrr = totalInvested > 0 ? Number((weightedIrrNumerator / totalInvested).toFixed(2)) : 0;
        const netGain = Number((totalValuation - totalInvested).toFixed(2));

        // Validate all commercial deals
        let totalPipeline = 0;
        let weightedPipeline = 0;

        for (const deal of dealList) {
            this.validateDeal(deal);
            totalPipeline += deal.estimatedValueUsd;
            weightedPipeline += deal.estimatedValueUsd * deal.probability;
        }

        // Calculate milestone completion rate
        let completedMilestones = 0;
        for (const ms of milestoneList) {
            if (!ms.milestoneId || !ms.description) {
                throw new ReportingPipelineError("SCHEMA_VIOLATION", "Milestone record must contain milestoneId and description");
            }
            if (ms.completed) completedMilestones += 1;
        }

        const completionRate = milestoneList.length > 0
            ? Number(((completedMilestones / milestoneList.length) * 100).toFixed(1))
            : 100.0;

        const reportId = randomUUID();
        const generatedAt = new Date().toISOString();

        const baseSummary = {
            reportId,
            reportTitle: title,
            reportingPeriod: period,
            totalCapitalInvestedUsd: Number(totalInvested.toFixed(2)),
            totalPortfolioValuationUsd: Number(totalValuation.toFixed(2)),
            netUnrealizedGainUsd: netGain,
            weightedAverageIrrPct: weightedAverageIrr,
            totalPipelineValueUsd: Number(totalPipeline.toFixed(2)),
            weightedPipelineValueUsd: Number(weightedPipeline.toFixed(2)),
            milestoneCompletionRatePct: completionRate,
            generatedAt,
        };

        const auditChecksum = computeAuditChecksum(baseSummary);

        return {
            ...baseSummary,
            auditChecksum,
        };
    }

    public static parseDocumentFeed(rawFeed: string): EnterpriseReportingInput {
        if (!rawFeed || typeof rawFeed !== "string" || rawFeed.trim().length === 0) {
            throw new ReportingPipelineError("EMPTY_INPUT", "Raw document feed is empty");
        }
        let parsed: unknown;
        try {
            parsed = JSON.parse(rawFeed);
        } catch (err) {
            throw new ReportingPipelineError("PIPELINE_DEPENDENCY_ERROR", `Failed to parse upstream document store payload: ${(err as Error).message}`);
        }
        if (!parsed || typeof parsed !== "object") {
            throw new ReportingPipelineError("MALFORMED_PAYLOAD", "Parsed document feed must be an object");
        }
        return parsed as EnterpriseReportingInput;
    }
}
