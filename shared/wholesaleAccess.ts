export function canAccessWholesale(user: {role?:string;employeeRole?:string|null}|null|undefined):boolean {
 return user?.role==='admin'||(user?.role==='manager'&&(user.employeeRole==='Менеджер'||user.employeeRole==='Завсклад'))
}
