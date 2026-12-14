import type {CrmLead,CrmOwner} from './crm.ts'
export type DistributionOwner=CrmOwner&{active:number}
export type DistributionLead=CrmLead&{ownerAvailable:boolean}
export type DistributionList={ok:true;leads:DistributionLead[];owners:DistributionOwner[];counts:{unassigned:number;inactive:number;assigned:number};total:number;hasMore:boolean}
