import type {Field} from '../cash-forecasts/model.js';
export const definitions:{phase:string;action:string;title:string;scope:string;review:boolean;grant?:string;fields:Field[]}[]=
[
  {
    "phase": "P9DO",
    "action": "open_management_month",
    "title": "Start a monthly management statement",
    "scope": "new",
    "review": false,
    "fields": [
      {
        "key": "title",
        "label": "Statement name",
        "type": "text"
      },
      {
        "key": "month",
        "label": "Reporting month",
        "type": "month"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9DP",
    "action": "attach_management_close",
    "title": "Attach the sealed company income statement",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "seal",
        "label": "Sealed monthly company close",
        "type": "groupSeal"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9DQ",
    "action": "include_management_branch",
    "title": "Include a company branch",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "branchId",
        "label": "Company branch",
        "type": "branch"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9DR",
    "action": "define_management_department",
    "title": "Define a reporting department",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9DS",
    "action": "register_cost_center",
    "title": "Register a cost center",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "branchId",
        "label": "Registered branch",
        "type": "managementBranch",
        "optional": true
      },
      {
        "key": "department",
        "label": "Registered department",
        "type": "managementDepartment",
        "optional": true
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9DT",
    "action": "inspect_management_chart",
    "title": "Inspect the closed income statement accounts",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9DU",
    "action": "assign_direct_costs",
    "title": "Attribute an account to cost centers",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "account",
        "label": "Company income statement account",
        "type": "managementAccount"
      },
      {
        "key": "allocations",
        "label": "Cost center amounts",
        "type": "managementAllocations"
      },
      {
        "key": "reference",
        "label": "Evidence reference",
        "type": "text"
      },
      {
        "key": "zeroActivity",
        "label": "Documented zero gross activity",
        "type": "select",
        "choices": [
          "confirmed_no_gross_activity"
        ],
        "optional": true
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9DV",
    "action": "assign_gross_activity",
    "title": "Attribute offsetting gross activity",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "account",
        "label": "Company income statement account",
        "type": "managementAccount"
      },
      {
        "key": "grossRows",
        "label": "Signed activity and references",
        "type": "managementGrossRows"
      },
      {
        "key": "reference",
        "label": "Evidence reference",
        "type": "text"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9DW",
    "action": "reuse_budget_attribution",
    "title": "Reuse a dated operating budget attribution",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "attribution",
        "label": "Budget allocation edition",
        "type": "budgetAttribution"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9DX",
    "action": "review_unassigned_balances",
    "title": "Show the unassigned account balances",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9DY",
    "action": "define_shared_weights",
    "title": "Set shared cost allocation weights",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "weights",
        "label": "Cost center weights",
        "type": "managementWeights"
      },
      {
        "key": "reference",
        "label": "Evidence reference",
        "type": "text"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9DZ",
    "action": "allocate_shared_balance",
    "title": "Allocate an unassigned shared cost",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "account",
        "label": "Company income statement account",
        "type": "managementAccount"
      },
      {
        "key": "weights",
        "label": "Shared cost weights",
        "type": "edition",
        "choices": [
          "define_shared_weights"
        ]
      },
      {
        "key": "reference",
        "label": "Evidence reference",
        "type": "text"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EA",
    "action": "withdraw_management_allocation",
    "title": "Withdraw an account allocation",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "account",
        "label": "Company income statement account",
        "type": "managementAccount"
      },
      {
        "key": "allocation",
        "label": "Current account allocation",
        "type": "edition",
        "choices": [
          "assign_direct_costs",
          "assign_gross_activity",
          "reuse_budget_attribution",
          "allocate_shared_balance"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EB",
    "action": "submit_management_basis",
    "title": "Submit the attributed reporting basis",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EC",
    "action": "review_management_basis",
    "title": "Review the attributed reporting basis",
    "scope": "workbook",
    "review": true,
    "fields": [
      {
        "key": "submission",
        "label": "Submitted attribution basis",
        "type": "edition",
        "choices": [
          "submit_management_basis"
        ]
      },
      {
        "key": "decision",
        "label": "Decision",
        "type": "select",
        "choices": [
          "approve",
          "request_changes"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9ED",
    "action": "prepare_branch_income",
    "title": "Prepare branch income statements",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "approval",
        "label": "Approved attribution basis",
        "type": "edition",
        "choices": [
          "review_management_basis"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EE",
    "action": "prepare_department_income",
    "title": "Prepare department income statements",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "approval",
        "label": "Approved attribution basis",
        "type": "edition",
        "choices": [
          "review_management_basis"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EF",
    "action": "prepare_cost_center_income",
    "title": "Prepare cost center income statements",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "approval",
        "label": "Approved attribution basis",
        "type": "edition",
        "choices": [
          "review_management_basis"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EG",
    "action": "reconcile_management_views",
    "title": "Tie management statements to the company",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "branch",
        "label": "Branch statement",
        "type": "edition",
        "choices": [
          "prepare_branch_income"
        ]
      },
      {
        "key": "department",
        "label": "Department statement",
        "type": "edition",
        "choices": [
          "prepare_department_income"
        ]
      },
      {
        "key": "center",
        "label": "Cost center statement",
        "type": "edition",
        "choices": [
          "prepare_cost_center_income"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EH",
    "action": "open_management_analysis",
    "title": "Open an analysis edition",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "statement",
        "label": "Reconciled management statement",
        "type": "edition",
        "choices": [
          "reconcile_management_views"
        ]
      },
      {
        "key": "label",
        "label": "Analysis edition name",
        "type": "text"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EI",
    "action": "propose_management_adjustment",
    "title": "Propose a cost-center reclassification",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "analysis",
        "label": "Analysis edition",
        "type": "edition",
        "choices": [
          "open_management_analysis"
        ]
      },
      {
        "key": "account",
        "label": "Income statement account",
        "type": "managementAccount"
      },
      {
        "key": "fromCenter",
        "label": "Transfer from",
        "type": "managementDestination"
      },
      {
        "key": "toCenter",
        "label": "Transfer to",
        "type": "managementDestination"
      },
      {
        "key": "transferCents",
        "label": "Amount to reclassify (USD)",
        "type": "signedCents"
      },
      {
        "key": "reference",
        "label": "Supporting document reference",
        "type": "text"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EJ",
    "action": "withdraw_management_adjustment",
    "title": "Withdraw a pending proposal",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "proposal",
        "label": "Adjustment proposal or reversal",
        "type": "edition",
        "choices": [
          "propose_management_adjustment",
          "request_management_reversal"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EK",
    "action": "decide_management_adjustment",
    "title": "Review a proposed adjustment",
    "scope": "workbook",
    "review": true,
    "fields": [
      {
        "key": "proposal",
        "label": "Adjustment proposal or reversal",
        "type": "edition",
        "choices": [
          "propose_management_adjustment",
          "request_management_reversal"
        ]
      },
      {
        "key": "decision",
        "label": "Decision",
        "type": "select",
        "choices": [
          "approve",
          "return"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EL",
    "action": "request_management_reversal",
    "title": "Reverse an approved management adjustment",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "original",
        "label": "Original approved adjustment",
        "type": "edition",
        "choices": [
          "decide_management_adjustment"
        ]
      },
      {
        "key": "reference",
        "label": "Reversal evidence",
        "type": "text"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EM",
    "action": "build_adjusted_centers",
    "title": "Prepare adjusted cost-center statements",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "analysis",
        "label": "Analysis edition",
        "type": "edition",
        "choices": [
          "open_management_analysis"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EN",
    "action": "rollup_adjusted_dimensions",
    "title": "Roll up adjusted branches and departments",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "centers",
        "label": "Adjusted cost-center statements",
        "type": "edition",
        "choices": [
          "build_adjusted_centers"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EO",
    "action": "reconcile_management_adjustments",
    "title": "Reconcile original and adjusted accounts",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "rollup",
        "label": "Adjusted branch and department statements",
        "type": "edition",
        "choices": [
          "rollup_adjusted_dimensions"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EP",
    "action": "trace_management_movement",
    "title": "Trace an adjustment to its evidence",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "reconciliation",
        "label": "Account reconciliation",
        "type": "edition",
        "choices": [
          "reconcile_management_adjustments"
        ]
      },
      {
        "key": "decision",
        "label": "Posted adjustment or reversal",
        "type": "edition",
        "choices": [
          "decide_management_adjustment"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9EQ",
    "action": "write_management_commentary",
    "title": "Write management commentary",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "reconciliation",
        "label": "Account reconciliation",
        "type": "edition",
        "choices": [
          "reconcile_management_adjustments"
        ]
      },
      {
        "key": "commentary",
        "label": "Management commentary",
        "type": "textarea"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9ER",
    "action": "prepare_management_packet",
    "title": "Prepare the management packet",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "commentary",
        "label": "Reconciliation commentary",
        "type": "edition",
        "choices": [
          "write_management_commentary"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9ES",
    "action": "approve_management_packet",
    "title": "Independently approve the management packet",
    "scope": "workbook",
    "review": true,
    "fields": [
      {
        "key": "packet",
        "label": "Prepared management packet",
        "type": "edition",
        "choices": [
          "prepare_management_packet"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9ET",
    "action": "export_management_csv",
    "title": "Download the approved management CSV",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "approval",
        "label": "Independently approved packet",
        "type": "edition",
        "choices": [
          "approve_management_packet"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ],
    "grant": "finance:export"
  },
  {
    "phase": "P9EU",
    "action": "archive_management_packet",
    "title": "Archive and recover the approved packet",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "approval",
        "label": "Independently approved packet",
        "type": "edition",
        "choices": [
          "approve_management_packet"
        ]
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ],
    "grant": "finance:export"
  }
];
