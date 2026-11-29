import { describe, expect, it } from "vitest";
import {
  TechnicalDeliverablePackage,
  TechnicalDeliverableValidator,
} from "@/lib/deliverable-verification";

describe("Technical Deliverable & Specification Verification", () => {
  const validPackage: TechnicalDeliverablePackage = {
    id: "PKG-EIC-401",
    title: "Pump Station Motor Control & Instrumentation Specification",
    discipline: "multi_disciplinary",
    revision: "Rev-0",
    sections: [
      {
        id: "scope",
        title: "Scope of Work",
        content: "Detailed engineering scope covering low-voltage distribution, MCC switchgear, and telemetry interfaces.",
      },
      {
        id: "standards",
        title: "Design Standards and Regulatory Codes",
        content: "Compliance with AS/NZS 3000 electrical installations and AS/NZS 61439 switchgear assemblies.",
      },
      {
        id: "protection",
        title: "Protection and Safety Interlocks",
        content: "Coordinated circuit breaker protection curves, emergency stops, and thermal overload relays.",
      },
      {
        id: "quality",
        title: "Quality Assurance and Commissioning Criteria",
        content: "Factory acceptance testing (FAT) protocol and site commissioning verification checklists.",
      },
    ],
    equipmentSchedule: [
      {
        tagId: "PUMP-MTR-01",
        category: "motor",
        ratingKw: 75.0,
        operatingVoltage: 400.0,
        safetyInterlockId: "ESTOP-ZONE-1",
      },
      {
        tagId: "FLOW-TX-01",
        category: "instrumentation",
        operatingVoltage: 24.0,
      },
    ],
    referencedStandards: ["AS/NZS 3000", "IEC 61508"],
  };

  it("1. normal valid deliverable package passes with high score and approval status", () => {
    const validator = new TechnicalDeliverableValidator({ minPassScore: 85.0 });
    const result = validator.verify(validPackage);

    expect(result.packageId).toBe("PKG-EIC-401");
    expect(result.status).toBe("APPROVED_FOR_CONSTRUCTION");
    expect(result.passed).toBe(true);
    expect(result.score).toBe(100);
    expect(result.defects).toHaveLength(0);
    expect(result.sectionsEvaluated).toBe(4);
    expect(result.equipmentCount).toBe(2);
  });

  it("2. empty package sections and schedule handled gracefully without exceptions or NaN", () => {
    const validator = new TechnicalDeliverableValidator();
    const emptyPkg: TechnicalDeliverablePackage = {
      id: "PKG-EMPTY-00",
      title: "Draft Initial Package",
      discipline: "electrical",
      revision: "Rev-A",
      sections: [],
      equipmentSchedule: [],
    };

    const result = validator.verify(emptyPkg);
    expect(result.passed).toBe(false);
    expect(result.status).toBe("REJECTED");
    expect(result.sectionsEvaluated).toBe(0);
    expect(result.equipmentCount).toBe(0);
    expect(typeof result.score).toBe("number");
    expect(isNaN(result.score)).toBe(false);
  });

  it("3. malformed input throws clear typed validation errors", () => {
    expect(() => new TechnicalDeliverableValidator({ minPassScore: 120 })).toThrow(RangeError);
    expect(() => new TechnicalDeliverableValidator({ minPassScore: -5 })).toThrow(RangeError);

    const validator = new TechnicalDeliverableValidator();
    // @ts-expect-error Testing invalid runtime input
    expect(() => validator.verify(null)).toThrow(TypeError);

    expect(() =>
      validator.verify({
        ...validPackage,
        id: "   ",
      })
    ).toThrow(/Package ID cannot be empty/);

    expect(() =>
      validator.verify({
        ...validPackage,
        revision: "Draft_v2", // Invalid revision format
      })
    ).toThrow(/Invalid revision format/);
  });

  it("4. boundary values score transitions at exact threshold", () => {
    const validator = new TechnicalDeliverableValidator({ minPassScore: 85.0 });

    // Missing 1 mandatory section = penalty 12 -> score = 88 >= 85 (Approved)
    const borderlineApproved: TechnicalDeliverablePackage = {
      ...validPackage,
      sections: validPackage.sections.filter((s) => s.id !== "quality"),
    };
    const resApproved = validator.verify(borderlineApproved);
    expect(resApproved.score).toBe(88);
    expect(resApproved.status).toBe("APPROVED_FOR_CONSTRUCTION");
    expect(resApproved.passed).toBe(true);

    // Missing 2 mandatory sections = penalty 24 -> score = 76 < 85 (Revise and resubmit)
    const borderlineRevise: TechnicalDeliverablePackage = {
      ...validPackage,
      sections: validPackage.sections.filter((s) => s.id !== "quality" && s.id !== "protection"),
      equipmentSchedule: [
        {
          tagId: "FLOW-TX-01",
          category: "instrumentation",
        },
      ],
    };
    const resRevise = validator.verify(borderlineRevise);
    expect(resRevise.score).toBe(76);
    expect(resRevise.status).toBe("REVISE_AND_RESUBMIT");
    expect(resRevise.passed).toBe(false);
  });

  it("5. critical safety defect forces rejection and audit remediation", () => {
    const validator = new TechnicalDeliverableValidator({ strictInterlockCheck: true });

    const unsafePkg: TechnicalDeliverablePackage = {
      ...validPackage,
      equipmentSchedule: [
        {
          tagId: "FEED-PUMP-01",
          category: "motor",
          ratingKw: 150.0,
          operatingVoltage: 400.0,
          safetyInterlockId: "", // Missing mandatory safety interlock
        },
      ],
    };

    const result = validator.verify(unsafePkg);
    expect(result.status).toBe("REJECTED");
    expect(result.passed).toBe(false);

    const safetyDefect = result.defects.find((d) => d.code === "MISSING_SAFETY_INTERLOCK");
    expect(safetyDefect).toBeDefined();
    expect(safetyDefect?.severity).toBe("CRITICAL_SAFETY");
    expect(safetyDefect?.remediation).toContain("emergency-stop");
  });

  it("6. invariant property guarantees score is strictly in [0, 100]", () => {
    const validator = new TechnicalDeliverableValidator();

    const edgeCases: TechnicalDeliverablePackage[] = [
      validPackage,
      {
        ...validPackage,
        sections: [],
        equipmentSchedule: [
          { tagId: "MTR-1", category: "motor", operatingVoltage: -400 },
          { tagId: "MTR-2", category: "motor", operatingVoltage: -11000 },
        ],
      },
    ];

    for (const pkg of edgeCases) {
      const result = validator.verify(pkg);
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThanOrEqual(100);
      if (result.defects.some((d) => d.severity === "CRITICAL_SAFETY")) {
        expect(result.passed).toBe(false);
        expect(result.status).toBe("REJECTED");
      }
    }
  });
});
