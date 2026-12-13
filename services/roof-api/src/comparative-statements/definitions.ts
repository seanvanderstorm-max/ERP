import type {Field} from '../cash-forecasts/model.js';
export const definitions:{phase:string;action:string;title:string;scope:string;review:boolean;grant?:string;fields:Field[]}[]=
[
  {
    "phase": "P9CH",
    "action": "create_comparison",
    "title": "Start a monthly comparison",
    "scope": "new",
    "review": false,
    "fields": [
      {
        "key": "title",
        "label": "Comparison name",
        "type": "text"
      },
      {
        "key": "currentMonth",
        "label": "Current reporting month",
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
    "phase": "P9CI",
    "action": "attach_prior_close",
    "title": "Attach the prior monthly close",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "seal",
        "label": "Prior sealed company close",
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
    "phase": "P9CJ",
    "action": "attach_current_close",
    "title": "Attach the current monthly close",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "seal",
        "label": "Current sealed company close",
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
    "phase": "P9CK",
    "action": "compare_chart_coverage",
    "title": "Compare chart coverage",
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
    "phase": "P9CL",
    "action": "map_renamed_account",
    "title": "Map a renamed reporting account",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "priorCode",
        "label": "Prior account code",
        "type": "text"
      },
      {
        "key": "currentCode",
        "label": "Current account code",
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
    "phase": "P9CM",
    "action": "validate_classifications",
    "title": "Validate comparable classifications",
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
    "phase": "P9CN",
    "action": "compare_income",
    "title": "Prepare comparative income statements",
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
    "phase": "P9CO",
    "action": "compare_balance_sheets",
    "title": "Prepare comparative balance sheets",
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
    "phase": "P9CP",
    "action": "calculate_variances",
    "title": "Calculate account variances",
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
    "phase": "P9CQ",
    "action": "set_materiality",
    "title": "Set material variance thresholds",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "amountCents",
        "label": "Absolute threshold in cents",
        "type": "cents"
      },
      {
        "key": "basisPoints",
        "label": "Percentage threshold in basis points",
        "type": "integer"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9CR",
    "action": "list_material_exceptions",
    "title": "Identify material exceptions",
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
    "phase": "P9CS",
    "action": "explain_variance",
    "title": "Explain a material variance",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "code",
        "label": "Reporting account code",
        "type": "text"
      },
      {
        "key": "explanation",
        "label": "Variance explanation",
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
    "phase": "P9CT",
    "action": "review_variance",
    "title": "Review a variance explanation",
    "scope": "workbook",
    "review": true,
    "fields": [
      {
        "key": "explanation",
        "label": "Saved explanation",
        "type": "edition",
        "choices": [
          "explain_variance"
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
    "phase": "P9CU",
    "action": "trace_account",
    "title": "Trace an account to both monthly closes",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "code",
        "label": "Reporting account code",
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
    "phase": "P9CV",
    "action": "designate_cash",
    "title": "Identify cash and cash equivalents",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "code",
        "label": "Reporting account code",
        "type": "text"
      },
      {
        "key": "designation",
        "label": "Treatment",
        "type": "select",
        "choices": [
          "cash",
          "cash_equivalent",
          "remove"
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
    "phase": "P9CW",
    "action": "classify_movement",
    "title": "Classify a balance sheet movement",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "code",
        "label": "Reporting account code",
        "type": "text"
      },
      {
        "key": "treatment",
        "label": "Evidence for activity classification",
        "type": "select",
        "choices": [
          "single_activity",
          "documented_split"
        ]
      },
      {
        "key": "bucket",
        "label": "Cash flow activity",
        "type": "select",
        "choices": [
          "operating",
          "investing",
          "financing",
          "equity",
          "noncash",
          "mixed"
        ]
      },
      {
        "key": "sourceReference",
        "label": "Supporting workpaper reference",
        "type": "text"
      },
      {
        "key": "operatingCents",
        "label": "Operating signed cash movement",
        "type": "signedCents",
        "optional": true
      },
      {
        "key": "investingCents",
        "label": "Investing signed cash movement",
        "type": "signedCents",
        "optional": true
      },
      {
        "key": "financingCents",
        "label": "Financing signed cash movement",
        "type": "signedCents",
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
    "phase": "P9CX",
    "action": "record_noncash_pair",
    "title": "Identify a noncash exchange",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "fromCode",
        "label": "Funding account code",
        "type": "text"
      },
      {
        "key": "toCode",
        "label": "Receiving account code",
        "type": "text"
      },
      {
        "key": "amountCents",
        "label": "Noncash amount in cents",
        "type": "cents"
      },
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9CY",
    "action": "review_cash_basis",
    "title": "Review cash flow classifications",
    "scope": "workbook",
    "review": true,
    "fields": [
      {
        "key": "reason",
        "label": "Supporting note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9CZ",
    "action": "freeze_comparison_basis",
    "title": "Freeze the comparison basis",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "review",
        "label": "Approved cash flow classifications",
        "type": "edition",
        "choices": [
          "review_cash_basis"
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
    "phase": "P9DA",
    "action": "open_cash_bridge",
    "title": "Establish opening cash",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "basis",
        "label": "Basis",
        "type": "edition",
        "choices": [
          "freeze_comparison_basis"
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
    "phase": "P9DB",
    "action": "calculate_operating_cash",
    "title": "Calculate operating cash flow",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "opening",
        "label": "Opening",
        "type": "edition",
        "choices": [
          "open_cash_bridge"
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
    "phase": "P9DC",
    "action": "calculate_investing_cash",
    "title": "Calculate investing cash flow",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "opening",
        "label": "Opening",
        "type": "edition",
        "choices": [
          "open_cash_bridge"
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
    "phase": "P9DD",
    "action": "calculate_financing_cash",
    "title": "Calculate financing cash flow",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "opening",
        "label": "Opening",
        "type": "edition",
        "choices": [
          "open_cash_bridge"
        ]
      },
      {
        "key": "signedCapitalCents",
        "label": "Documented net cash capital (USD)",
        "type": "signedCents"
      },
      {
        "key": "capitalReference",
        "label": "Capital contribution or distribution evidence",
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
    "phase": "P9DE",
    "action": "disclose_noncash_activity",
    "title": "Disclose noncash transactions",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "opening",
        "label": "Opening",
        "type": "edition",
        "choices": [
          "open_cash_bridge"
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
    "phase": "P9DF",
    "action": "reconcile_closing_cash",
    "title": "Reconcile closing cash",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "opening",
        "label": "Opening",
        "type": "edition",
        "choices": [
          "open_cash_bridge"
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
    "phase": "P9DG",
    "action": "open_equity_bridge",
    "title": "Establish opening equity",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "basis",
        "label": "Basis",
        "type": "edition",
        "choices": [
          "freeze_comparison_basis"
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
    "phase": "P9DH",
    "action": "explain_equity_movement",
    "title": "Separate earnings and capital movements",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "opening",
        "label": "Opening",
        "type": "edition",
        "choices": [
          "open_equity_bridge"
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
    "phase": "P9DI",
    "action": "reconcile_closing_equity",
    "title": "Reconcile closing equity",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "movement",
        "label": "Movement",
        "type": "edition",
        "choices": [
          "explain_equity_movement"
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
    "phase": "P9DJ",
    "action": "check_statement_ties",
    "title": "Cross-check statement totals",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "cash",
        "label": "Cash",
        "type": "edition",
        "choices": [
          "reconcile_closing_cash"
        ]
      },
      {
        "key": "equity",
        "label": "Equity",
        "type": "edition",
        "choices": [
          "reconcile_closing_equity"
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
    "phase": "P9DK",
    "action": "annotate_comparison",
    "title": "Explain comparative results",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "checks",
        "label": "Statement checks",
        "type": "edition",
        "choices": [
          "check_statement_ties"
        ]
      },
      {
        "key": "commentary",
        "label": "Statement commentary",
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
    "phase": "P9DL",
    "action": "approve_comparative_packet",
    "title": "Review the comparative packet",
    "scope": "workbook",
    "review": true,
    "fields": [
      {
        "key": "checks",
        "label": "Statement checks",
        "type": "edition",
        "choices": [
          "check_statement_ties"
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
    "phase": "P9DM",
    "action": "export_comparative_csv",
    "title": "Export the approved comparative CSV",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "approval",
        "label": "Approval",
        "type": "edition",
        "choices": [
          "approve_comparative_packet"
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
    "phase": "P9DN",
    "action": "archive_comparative_packet",
    "title": "Archive and verify the comparative packet",
    "scope": "workbook",
    "review": false,
    "fields": [
      {
        "key": "approval",
        "label": "Approval",
        "type": "edition",
        "choices": [
          "approve_comparative_packet"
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
