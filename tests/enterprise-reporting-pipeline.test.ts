import { describe, it, expect } from "vitest";
import {
    EnterpriseReportingPipeline,
    ReportingPipelineError,
    CommercialDeal,
    CapitalDeployment,
    DeliveryMilestone,
} from "../src/lib/enterprise-reporting-pipeline";

describe("Enterprise Reporting & CRM Pipeline Engine", () => {
    // 1. Normal case
    it("generates investor report with verified financial metrics and audit checksum", () => {
        const capitalInvestments: CapitalDeployment[] = [
            {
                assetId: "EQ-101",
                assetClass: "Infrastructure Equity",
                investedAmountUsd: 1_000_000,
                currentValuationUsd: 1_250_000,
                targetIrrPct: 18.5,
            },
            {
                assetId: "RE-202",
                assetClass: "Commercial Assets",
                investedAmountUsd: 500_000,
                currentValuationUsd: 600_000,
                targetIrrPct: 14.0,
            },
        ];

        const commercialDeals: CommercialDeal[] = [
            {
                id: "DEAL-01",
                clientName: "Sovereign Utilities Ltd",
                stage: "proposal",
                estimatedValueUsd: 300_000,
                probability: 0.6,
                closeDate: "2026-12-15",
            },
            {
                id: "DEAL-02",
                clientName: "Pacific Grid Corp",
                stage: "closed_won",
                estimatedValueUsd: 200_000,
                probability: 1.0,
                closeDate: "2026-11-20",
            },
        ];

        const deliveryMilestones: DeliveryMilestone[] = [
            { milestoneId: "MS-1", description: "Telemetry Connector Deploy", targetDate: "2026-11-01", completed: true },
            { milestoneId: "MS-2", description: "Audit Vault Sync", targetDate: "2026-11-15", completed: true },
            { milestoneId: "MS-3", description: "Executive Signoff", targetDate: "2026-12-01", completed: false },
        ];

        const report = EnterpriseReportingPipeline.generateInvestorReport({
            reportTitle: "Q4 2026 Strategic Asset Portfolio",
            reportingPeriod: "2026-Q4",
            capitalInvestments,
            commercialDeals,
            deliveryMilestones,
        });

        expect(report.reportTitle).toBe("Q4 2026 Strategic Asset Portfolio");
        expect(report.totalCapitalInvestedUsd).toBe(1_500_000);
        expect(report.totalPortfolioValuationUsd).toBe(1_850_000);
        expect(report.netUnrealizedGainUsd).toBe(350_000);
        expect(report.totalPipelineValueUsd).toBe(500_000);
        expect(report.weightedPipelineValueUsd).toBe(380_000); // 300k*0.6 + 200k*1.0
        expect(report.milestoneCompletionRatePct).toBe(66.7);
        expect(report.auditChecksum).toHaveLength(64);
    });

    // 2. Empty input
    it("rejects empty input payloads with clear error", () => {
        expect(() => {
            // @ts-expect-error testing runtime empty input
            EnterpriseReportingPipeline.generateInvestorReport(null);
        }).toThrow(ReportingPipelineError);

        expect(() => {
            EnterpriseReportingPipeline.generateInvestorReport({
                reportTitle: "",
                reportingPeriod: "   ",
            });
        }).toThrow(ReportingPipelineError);
    });

    // 3. Malformed input
    it("flags malformed financial values and invalid deal probabilities", () => {
        expect(() => {
            EnterpriseReportingPipeline.generateInvestorReport({
                reportTitle: "Invalid Deal Report",
                reportingPeriod: "2026-Q4",
                commercialDeals: [
                    {
                        id: "BAD-DEAL",
                        clientName: "Malicious Actor",
                        stage: "lead",
                        estimatedValueUsd: 100_000,
                        probability: 1.5, // Invalid probability > 1.0
                        closeDate: "2026-12-01",
                    },
                ],
            });
        }).toThrow(/Deal probability must be between 0.0 and 1.0/);

        expect(() => {
            EnterpriseReportingPipeline.generateInvestorReport({
                reportTitle: "Negative Capital Report",
                reportingPeriod: "2026-Q4",
                capitalInvestments: [
                    {
                        assetId: "NEG-01",
                        assetClass: "Bad Asset",
                        investedAmountUsd: -50_000,
                        currentValuationUsd: 100_000,
                        targetIrrPct: 10,
                    },
                ],
            });
        }).toThrow(/Invalid invested amount/);
    });

    // 4. Boundary value
    it("handles boundary condition with zero deals and zero capital deployment", () => {
        const report = EnterpriseReportingPipeline.generateInvestorReport({
            reportTitle: "Inception Report",
            reportingPeriod: "2026-Q4",
            capitalInvestments: [],
            commercialDeals: [],
            deliveryMilestones: [],
        });

        expect(report.totalCapitalInvestedUsd).toBe(0);
        expect(report.totalPortfolioValuationUsd).toBe(0);
        expect(report.netUnrealizedGainUsd).toBe(0);
        expect(report.weightedAverageIrrPct).toBe(0);
        expect(report.totalPipelineValueUsd).toBe(0);
        expect(report.weightedPipelineValueUsd).toBe(0);
        expect(report.milestoneCompletionRatePct).toBe(100);
        expect(report.auditChecksum).toBeDefined();
    });

    // 5. Dependency failure / upstream parse failure
    it("handles upstream document store parsing failure with PIPELINE_DEPENDENCY_ERROR", () => {
        const corruptedPayload = "{ malformed: json: [unclosed }";

        expect(() => {
            EnterpriseReportingPipeline.parseDocumentFeed(corruptedPayload);
        }).toThrow(ReportingPipelineError);

        expect(() => {
            EnterpriseReportingPipeline.parseDocumentFeed(corruptedPayload);
        }).toThrow(/Failed to parse upstream document store payload/);
    });

    // 6. Invariant property that must always hold
    it("preserves financial balance invariant and probability bounds across random portfolios", () => {
        const testCases = [
            { invested: 100_000, valuation: 120_000, dealVal: 50_000, prob: 0.25 },
            { invested: 250_000, valuation: 210_000, dealVal: 80_000, prob: 0.75 },
            { invested: 1_200_000, valuation: 1_500_000, dealVal: 400_000, prob: 0.9 },
        ];

        for (const tc of testCases) {
            const report = EnterpriseReportingPipeline.generateInvestorReport({
                reportTitle: "Invariant Verification",
                reportingPeriod: "2026-Q4",
                capitalInvestments: [
                    {
                        assetId: "INV-ASSET",
                        assetClass: "Infrastructure",
                        investedAmountUsd: tc.invested,
                        currentValuationUsd: tc.valuation,
                        targetIrrPct: 15,
                    },
                ],
                commercialDeals: [
                    {
                        id: "INV-DEAL",
                        clientName: "Enterprise Co",
                        stage: "negotiation",
                        estimatedValueUsd: tc.dealVal,
                        probability: tc.prob,
                        closeDate: "2026-12-31",
                    },
                ],
            });

            // Invariant 1: Valuation - Invested === Net Gain
            expect(report.totalPortfolioValuationUsd - report.totalCapitalInvestedUsd).toBeCloseTo(report.netUnrealizedGainUsd, 2);
            // Invariant 2: Weighted pipeline <= Total pipeline
            expect(report.weightedPipelineValueUsd).toBeLessThanOrEqual(report.totalPipelineValueUsd);
            // Invariant 3: Completion rate in [0, 100]
            expect(report.milestoneCompletionRatePct).toBeGreaterThanOrEqual(0);
            expect(report.milestoneCompletionRatePct).toBeLessThanOrEqual(100);
        }
    });
});
