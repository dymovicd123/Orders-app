import {readFileSync} from 'node:fs'
// Minimal projections of the ERP tables for the isolated CRM domain tests.
export function automationFixture(db){
 db.exec(`CREATE TABLE team_timesheet(manager_id INTEGER,work_date TEXT,work_until TEXT);
  CREATE TABLE team_attendance_marks(manager_id INTEGER,work_date TEXT,status TEXT,finished_at TEXT);`)
 for(const name of ['0156_crm_order_links','0157_crm_inbox','0159_crm_tasks','0168_crm_automation','0169_crm_channels','0170_crm_customers','0171_crm_progress'])db.exec(readFileSync('migrations/'+name+'.sql','utf8'))
}
