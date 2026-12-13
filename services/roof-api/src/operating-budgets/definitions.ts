import type {Field} from '../cash-forecasts/model.js';
export const definitions:{phase:string;action:string;title:string;scope:string;review:boolean;grant?:string;fields:Field[]}[]=
[
  {
    "phase": "P9BA",
    "action": "create_budget",
    "title": "Create an operating budget",
    "scope": "new",
    "review": false,
    "fields": [
      {
        "key": "title",
        "label": "Plan name",
        "type": "text"
      },
      {
        "key": "startMonth",
        "label": "First budget month",
        "type": "month"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BB",
    "action": "register_branch",
    "title": "Include a company branch",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "branchId",
        "label": "Branch",
        "type": "branch"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BC",
    "action": "define_department",
    "title": "Define a reporting department",
    "scope": "budget",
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
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BD",
    "action": "define_account",
    "title": "Define a budget account",
    "scope": "budget",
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
        "key": "classification",
        "label": "Statement classification",
        "type": "select",
        "choices": [
          "income",
          "cost_of_sales",
          "expense",
          "asset"
        ]
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BE",
    "action": "enter_annual_line",
    "title": "Enter an annual budget line",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "line",
        "label": "Budget line code",
        "type": "text"
      },
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "account",
        "label": "Budget account",
        "type": "account"
      },
      {
        "key": "branch",
        "label": "Budget branch",
        "type": "budgetBranch",
        "optional": true
      },
      {
        "key": "department",
        "label": "Department code",
        "type": "department",
        "optional": true
      },
      {
        "key": "annualCents",
        "label": "Annual amount",
        "type": "cents"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BF",
    "action": "define_seasonality",
    "title": "Define seasonal weights",
    "scope": "budget",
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
        "label": "Monthly weights",
        "type": "weights"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BG",
    "action": "spread_seasonal_line",
    "title": "Spread a line by season",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "lineRef",
        "label": "Budget line",
        "type": "line"
      },
      {
        "key": "profile",
        "label": "Seasonality profile",
        "type": "profile"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BH",
    "action": "override_month",
    "title": "Revise a monthly amount",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "lineRef",
        "label": "Budget line",
        "type": "line"
      },
      {
        "key": "month",
        "label": "Budget month",
        "type": "month"
      },
      {
        "key": "amountCents",
        "label": "Amount",
        "type": "cents"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BI",
    "action": "plan_revenue_units",
    "title": "Plan units and selling price",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "line",
        "label": "Budget line code",
        "type": "text"
      },
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "account",
        "label": "Budget account",
        "type": "account"
      },
      {
        "key": "branch",
        "label": "Budget branch",
        "type": "budgetBranch",
        "optional": true
      },
      {
        "key": "department",
        "label": "Department code",
        "type": "department",
        "optional": true
      },
      {
        "key": "fromMonth",
        "label": "First active month",
        "type": "month"
      },
      {
        "key": "throughMonth",
        "label": "Last active month",
        "type": "month"
      },
      {
        "key": "units",
        "label": "Monthly units",
        "type": "quantity"
      },
      {
        "key": "unitPriceCents",
        "label": "Revenue per unit",
        "type": "cents"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BJ",
    "action": "plan_direct_cost",
    "title": "Cost the planned units",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "line",
        "label": "Budget line code",
        "type": "text"
      },
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "account",
        "label": "Budget account",
        "type": "account"
      },
      {
        "key": "lineRef",
        "label": "Budget line",
        "type": "line"
      },
      {
        "key": "unitCostCents",
        "label": "Cost per unit",
        "type": "cents"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BK",
    "action": "plan_headcount",
    "title": "Plan monthly staffing cost",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "line",
        "label": "Budget line code",
        "type": "text"
      },
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "account",
        "label": "Budget account",
        "type": "account"
      },
      {
        "key": "branch",
        "label": "Budget branch",
        "type": "budgetBranch",
        "optional": true
      },
      {
        "key": "department",
        "label": "Department code",
        "type": "department",
        "optional": true
      },
      {
        "key": "fromMonth",
        "label": "First active month",
        "type": "month"
      },
      {
        "key": "throughMonth",
        "label": "Last active month",
        "type": "month"
      },
      {
        "key": "headcount",
        "label": "Number of employees",
        "type": "integer"
      },
      {
        "key": "monthlyPayCents",
        "label": "Monthly pay per employee",
        "type": "cents"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BL",
    "action": "plan_labor_burden",
    "title": "Calculate employer burden",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "line",
        "label": "Budget line code",
        "type": "text"
      },
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "account",
        "label": "Budget account",
        "type": "account"
      },
      {
        "key": "lineRef",
        "label": "Budget line",
        "type": "line"
      },
      {
        "key": "rateBps",
        "label": "Rate in basis points",
        "type": "integer"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BM",
    "action": "plan_recurring_overhead",
    "title": "Plan recurring overhead",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "line",
        "label": "Budget line code",
        "type": "text"
      },
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "account",
        "label": "Budget account",
        "type": "account"
      },
      {
        "key": "branch",
        "label": "Budget branch",
        "type": "budgetBranch",
        "optional": true
      },
      {
        "key": "department",
        "label": "Department code",
        "type": "department",
        "optional": true
      },
      {
        "key": "fromMonth",
        "label": "First active month",
        "type": "month"
      },
      {
        "key": "throughMonth",
        "label": "Last active month",
        "type": "month"
      },
      {
        "key": "amountCents",
        "label": "Amount",
        "type": "cents"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BN",
    "action": "plan_capex",
    "title": "Plan a capital purchase",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "line",
        "label": "Budget line code",
        "type": "text"
      },
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "account",
        "label": "Budget account",
        "type": "account"
      },
      {
        "key": "branch",
        "label": "Budget branch",
        "type": "budgetBranch",
        "optional": true
      },
      {
        "key": "department",
        "label": "Department code",
        "type": "department",
        "optional": true
      },
      {
        "key": "month",
        "label": "Budget month",
        "type": "month"
      },
      {
        "key": "amountCents",
        "label": "Amount",
        "type": "cents"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BO",
    "action": "plan_depreciation",
    "title": "Schedule depreciation",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "line",
        "label": "Budget line code",
        "type": "text"
      },
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "account",
        "label": "Budget account",
        "type": "account"
      },
      {
        "key": "lineRef",
        "label": "Budget line",
        "type": "line"
      },
      {
        "key": "fromMonth",
        "label": "First active month",
        "type": "month"
      },
      {
        "key": "lifeMonths",
        "label": "Useful life in months",
        "type": "integer"
      },
      {
        "key": "salvageCents",
        "label": "Residual value",
        "type": "cents"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BP",
    "action": "define_overhead_pool",
    "title": "Designate an overhead pool",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "lineRef",
        "label": "Budget line",
        "type": "line"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BQ",
    "action": "allocate_overhead",
    "title": "Allocate pooled overhead",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "lineRef",
        "label": "Budget line",
        "type": "line"
      },
      {
        "key": "allocations",
        "label": "Allocation weights",
        "type": "allocationWeights"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BR",
    "action": "calculate_budget",
    "title": "Calculate the budget by month",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BS",
    "action": "submit_budget",
    "title": "Submit the calculated budget",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "report",
        "label": "Budget calculation",
        "type": "edition",
        "choices": [
          "calculate_budget"
        ]
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BT",
    "action": "approve_budget",
    "title": "Approve the submitted budget",
    "scope": "budget",
    "review": true,
    "fields": [
      {
        "key": "submission",
        "label": "Submitted budget",
        "type": "edition",
        "choices": [
          "submit_budget"
        ]
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BU",
    "action": "create_scenario",
    "title": "Start a budget scenario",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "label",
        "label": "Name",
        "type": "text"
      },
      {
        "key": "baseline",
        "label": "Approved baseline",
        "type": "edition",
        "choices": [
          "approve_budget"
        ]
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BV",
    "action": "stress_sales",
    "title": "Change selling prices in a scenario",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "scenario",
        "label": "Scenario",
        "type": "edition",
        "choices": [
          "create_scenario"
        ]
      },
      {
        "key": "changeBps",
        "label": "Change in basis points",
        "type": "signedInteger"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BW",
    "action": "stress_direct_cost",
    "title": "Change direct costs in a scenario",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "scenario",
        "label": "Scenario",
        "type": "edition",
        "choices": [
          "create_scenario"
        ]
      },
      {
        "key": "changeBps",
        "label": "Change in basis points",
        "type": "signedInteger"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BX",
    "action": "stress_workforce",
    "title": "Change labor costs in a scenario",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "scenario",
        "label": "Scenario",
        "type": "edition",
        "choices": [
          "create_scenario"
        ]
      },
      {
        "key": "changeBps",
        "label": "Change in basis points",
        "type": "signedInteger"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BY",
    "action": "compare_scenario",
    "title": "Compare a scenario to its baseline",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "scenario",
        "label": "Scenario",
        "type": "edition",
        "choices": [
          "create_scenario"
        ]
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9BZ",
    "action": "attach_sealed_actuals",
    "title": "Attach actuals from a sealed company close",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "seal",
        "label": "Sealed company close",
        "type": "groupSeal"
      },
      {
        "key": "month",
        "label": "Budget month",
        "type": "month"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9CA",
    "action": "compare_month",
    "title": "Compare actuals with a budget month",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "month",
        "label": "Budget month",
        "type": "month"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9CB",
    "action": "compare_year_to_date",
    "title": "Compare year-to-date results",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "throughMonth",
        "label": "Last active month",
        "type": "month"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9CC",
    "action": "attribute_actuals",
    "title": "Attribute actuals to budget dimensions",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "month",
        "label": "Budget month",
        "type": "month"
      },
      {
        "key": "account",
        "label": "Budget account",
        "type": "account"
      },
      {
        "key": "distribution",
        "label": "Actual allocation amounts",
        "type": "actualAllocations"
      },
      {
        "key": "reference",
        "label": "Evidence reference",
        "type": "text"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9CD",
    "action": "build_rolling_outlook",
    "title": "Combine closed months with the remaining budget",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "throughMonth",
        "label": "Last active month",
        "type": "month"
      },
      {
        "key": "scenarioComparison",
        "label": "Scenario comparison",
        "type": "edition",
        "choices": [
          "compare_scenario"
        ],
        "optional": true
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9CE",
    "action": "explain_variance",
    "title": "Explain a material variance",
    "scope": "budget",
    "review": false,
    "fields": [
      {
        "key": "outlook",
        "label": "Rolling outlook",
        "type": "edition",
        "choices": [
          "build_rolling_outlook"
        ]
      },
      {
        "key": "month",
        "label": "Budget month",
        "type": "month"
      },
      {
        "key": "account",
        "label": "Budget account",
        "type": "account"
      },
      {
        "key": "explanation",
        "label": "Variance explanation",
        "type": "textarea"
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9CF",
    "action": "approve_outlook",
    "title": "Approve the rolling outlook",
    "scope": "budget",
    "review": true,
    "fields": [
      {
        "key": "outlook",
        "label": "Rolling outlook",
        "type": "edition",
        "choices": [
          "build_rolling_outlook"
        ]
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  },
  {
    "phase": "P9CG",
    "action": "export_outlook",
    "title": "Export an approved outlook",
    "scope": "budget",
    "review": false,
    "grant": "finance:export",
    "fields": [
      {
        "key": "approval",
        "label": "Approved outlook",
        "type": "edition",
        "choices": [
          "approve_outlook"
        ]
      },
      {
        "key": "reason",
        "label": "Budget note",
        "type": "textarea"
      }
    ]
  }
];
