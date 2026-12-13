export const equipmentReports=[
  {path:'availability',label:'Equipment availability',asset:true,instant:true,grants:['production:read']},
  {path:'maintenance',label:'Maintenance due',instant:true,paged:true,grants:['material-receipts:read']},
  {path:'rental-exposure',label:'Rental exposure',paged:true,grants:['finance:entity','finance:read','purchasing:read']},
  {path:'company-costs',label:'Company equipment costs',grants:['finance:entity','finance:read','cost:read']},
];
