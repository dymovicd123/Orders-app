export const WHOLESALE_MANAGER_ROLE='Менеджер оптовых заказов'
export function isWholesaleManager(user:{role?:string;employeeRole?:string|null}|null|undefined):boolean{return user?.role==='manager'&&user.employeeRole===WHOLESALE_MANAGER_ROLE}
export function canManageWholesaleCosts(user:{role?:string;employeeRole?:string|null}|null|undefined):boolean{return user?.role==='admin'||(user?.role==='manager'&&user.employeeRole==='Завсклад')}
export function canAccessWholesale(user:{role?:string;employeeRole?:string|null}|null|undefined):boolean{return canManageWholesaleCosts(user)||isWholesaleManager(user)}
