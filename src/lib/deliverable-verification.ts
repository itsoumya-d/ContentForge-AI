/**
 * Technical specification and engineering deliverable verification engine.
 * Validates design packages, tag schedules, safety thresholds, and regulatory compliance.
 */

export type DefectSeverity = "CRITICAL_SAFETY" | "REGULATORY_CODE" | "SPECIFICATION_GAP" | "DOCUMENTATION_DEFECT";

export type SignOffStatus = "APPROVED_FOR_CONSTRUCTION" | "REVISE_AND_RESUBMIT" | "REJECTED";

export interface DesignSection {
  id: string;
  title: string;
  content: string;
  requiredCodes?: string[];
}

export interface EquipmentTagItem {
  tagId: string;
  category: "power" | "instrumentation" | "control" | "motor";
  ratingKw?: number;
  operatingVoltage?: number;
  safetyInterlockId?: string;
}

export interface TechnicalDeliverablePackage {
  id: string;
  title: string;
  discipline: "electrical" | "instrumentation" | "control" | "multi_disciplinary";
  revision: string; // e.g. "Rev-A", "Rev-0", "Rev-1"
  sections: DesignSection[];
  equipmentSchedule?: EquipmentTagItem[];
  referencedStandards?: string[];
}

export interface DeliverableDefect {
  code: string;
  severity: DefectSeverity;
  sectionOrTag: string;
  message: string;
  remediation: string;
}

export interface DeliverableValidationResult {
  packageId: string;
  status: SignOffStatus;
  score: number; // 0.0 to 100.0
  passed: boolean;
  defects: DeliverableDefect[];
  sectionsEvaluated: number;
  equipmentCount: number;
  verifiedAt: string;
}

export interface ValidationOptions {
  minPassScore?: number;
  strictInterlockCheck?: boolean;
  mandatorySections?: string[];
}

const DEFAULT_MANDATORY_SECTIONS = [
  "scope",
  "standards",
  "protection",
  "quality",
];

export class TechnicalDeliverableValidator {
  private readonly minPassScore: number;
  private readonly strictInterlockCheck: boolean;
  private readonly mandatorySections: string[];

  constructor(options?: ValidationOptions) {
    this.minPassScore = options?.minPassScore ?? 85.0;
    if (this.minPassScore < 0 || this.minPassScore > 100) {
      throw new RangeError(`minPassScore must be between 0 and 100, got ${this.minPassScore}`);
    }
    this.strictInterlockCheck = options?.strictInterlockCheck ?? true;
    this.mandatorySections = options?.mandatorySections ?? DEFAULT_MANDATORY_SECTIONS;
  }

  public verify(pkg: TechnicalDeliverablePackage): DeliverableValidationResult {
    if (!pkg || typeof pkg !== "object") {
      throw new TypeError("Deliverable package must be a valid object");
    }
    if (!pkg.id || !pkg.id.trim()) {
      throw new Error("Package ID cannot be empty");
    }
    if (!pkg.revision || !/^Rev-[0-9A-Z]+$/i.test(pkg.revision.trim())) {
      throw new Error(`Invalid revision format: '${pkg.revision}'. Expected format 'Rev-0', 'Rev-A', etc.`);
    }

    const defects: DeliverableDefect[] = [];
    const sections = pkg.sections || [];
    const equipment = pkg.equipmentSchedule || [];

    // 1. Mandatory design sections audit
    const presentSectionKeys = new Set(
      sections.map((s) => s.id.toLowerCase().trim())
    );
    for (const mandatory of this.mandatorySections) {
      if (!presentSectionKeys.has(mandatory.toLowerCase())) {
        defects.push({
          code: "MISSING_MANDATORY_SECTION",
          severity: "SPECIFICATION_GAP",
          sectionOrTag: mandatory,
          message: `Mandatory engineering design section '${mandatory}' is missing from deliverable package.`,
          remediation: `Add documented '${mandatory}' section detailing parameters and acceptance criteria.`,
        });
      }
    }

    // 2. Empty or substandard section content validation
    for (const sec of sections) {
      if (!sec.content || sec.content.trim().length < 20) {
        defects.push({
          code: "INSUFFICIENT_SECTION_DETAIL",
          severity: "DOCUMENTATION_DEFECT",
          sectionOrTag: sec.id,
          message: `Section '${sec.title}' contains fewer than 20 characters of technical specification.`,
          remediation: "Provide detailed functional description, circuit topology, or design calculations.",
        });
      }
    }

    // 3. Equipment & instrumentation schedule verification
    for (const eq of equipment) {
      if (!eq.tagId || !eq.tagId.trim()) {
        defects.push({
          code: "EMPTY_TAG_IDENTIFIER",
          severity: "SPECIFICATION_GAP",
          sectionOrTag: "equipment_schedule",
          message: "Equipment schedule contains an item with an empty tag identifier.",
          remediation: "Assign standardized ISA/IEC tag convention identifiers.",
        });
        continue;
      }

      if (eq.operatingVoltage !== undefined && eq.operatingVoltage < 0) {
        defects.push({
          code: "NEGATIVE_VOLTAGE_RATING",
          severity: "CRITICAL_SAFETY",
          sectionOrTag: eq.tagId,
          message: `Tag '${eq.tagId}' has invalid negative operating voltage: ${eq.operatingVoltage}V.`,
          remediation: "Correct nominal operating voltage to physical distribution levels.",
        });
      }

      if (this.strictInterlockCheck && (eq.category === "motor" || eq.category === "control")) {
        if (!eq.safetyInterlockId || !eq.safetyInterlockId.trim()) {
          defects.push({
            code: "MISSING_SAFETY_INTERLOCK",
            severity: "CRITICAL_SAFETY",
            sectionOrTag: eq.tagId,
            message: `Tag '${eq.tagId}' (${eq.category}) lacks specified safety interlock trip circuit reference.`,
            remediation: "Link emergency-stop, thermal overload, or process trip interlock tag.",
          });
        }
      }
    }

    // 4. Calculate deterministic quality score (0 to 100)
    let penalty = 0;
    for (const d of defects) {
      if (d.severity === "CRITICAL_SAFETY") penalty += 35;
      else if (d.severity === "REGULATORY_CODE") penalty += 20;
      else if (d.severity === "SPECIFICATION_GAP") penalty += 12;
      else if (d.severity === "DOCUMENTATION_DEFECT") penalty += 5;
    }

    const calculatedScore = Math.max(0, Math.min(100, Math.round(100 - penalty)));
    const hasCritical = defects.some((d) => d.severity === "CRITICAL_SAFETY");

    let status: SignOffStatus;
    let passed: boolean;

    if (hasCritical) {
      status = "REJECTED";
      passed = false;
    } else if (calculatedScore >= this.minPassScore) {
      status = "APPROVED_FOR_CONSTRUCTION";
      passed = true;
    } else if (calculatedScore >= 60) {
      status = "REVISE_AND_RESUBMIT";
      passed = false;
    } else {
      status = "REJECTED";
      passed = false;
    }

    return {
      packageId: pkg.id,
      status,
      score: calculatedScore,
      passed,
      defects,
      sectionsEvaluated: sections.length,
      equipmentCount: equipment.length,
      verifiedAt: new Date().toISOString(),
    };
  }
}
