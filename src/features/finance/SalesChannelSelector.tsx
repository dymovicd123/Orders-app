export type SalesChannel = 'all' | 'retail' | 'wholesale'
export const salesChannelLabel = (channel: SalesChannel) => channel === 'all' ? 'Общий' : channel === 'retail' ? 'Розница' : 'Опт'
export const retailOnlyReport = (report: string) => ['managers','leads','callCentre'].includes(report)
export function SalesChannelSelector({value,onChange}:{value:SalesChannel;onChange:(value:SalesChannel)=>void}) {
 return <div className="actions" role="group" aria-label="Канал продаж" style={{margin:'8px 0 14px'}}>
  {(['all','retail','wholesale'] as const).map(channel=><button type="button" key={channel} className={'secondary compact '+(value===channel?'is-active':'')} aria-pressed={value===channel} onClick={()=>onChange(channel)}>{salesChannelLabel(channel)}</button>)}
 </div>
}
