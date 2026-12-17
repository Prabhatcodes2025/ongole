const ADMIN_DASHBOARD_PERMISSIONS=new Set([
  "users.read","properties.read","properties.manage","pg.read","pg.manage",
  "agents.read","enquiries.read","subscriptions.read","payments.read",
  "analytics.read","reports.read","audit.read","settings.manage",
]);

export function canAccessAdminDashboard(context:unknown){
  if(!context||typeof context!=="object"||Array.isArray(context))return false;
  const value=context as{profile_status?:unknown;permissions?:unknown};
  if(value.profile_status!=="active"||!Array.isArray(value.permissions))return false;
  return value.permissions.some(permission=>typeof permission==="string"&&ADMIN_DASHBOARD_PERMISSIONS.has(permission));
}
