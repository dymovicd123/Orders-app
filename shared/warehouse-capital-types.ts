export type WarehouseCapitalRow = {
  stockId:number; source:'warehouse'|'boutique'; variantId:number|null; productId:number|null;
  product:string; gender:string; color:string; size:string; material:string; length:string;
  category:string; quantity:number; reserved:number; free:number;
  costPrice:number|null; salePrice:number|null;
  costValue:number|null; retailValue:number|null; grossPotential:number|null;
  archived:boolean; overReserved:boolean; modelOrdered?:number|null;
  wholesalePrice?:number|null;wholesaleValue?:number|null;history?:CapitalHistory;
}
export type WarehouseCapitalTotals = {
  quantity:number; reserved:number; free:number; pricedCostQuantity:number; pricedSaleQuantity:number;
  bothPricedQuantity:number; knownCost:number; knownSale:number; knownGrossPotential:number;
  knownFreeCost:number; knownReservedCost:number; missingCostQuantity:number; missingSaleQuantity:number;
  stockRows:number; zeroRows:number; negativeRows:number; overReservedRows:number; unlinkedPositiveRows:number;
}
export type WarehouseCapitalSnapshot = {
  ok:true; capturedAt:string; pricesAvailable:boolean; rows:WarehouseCapitalRow[];
  modelSalesQuality?:{originalOrders:number;fallbackOrders:number;missingOrders:number;retainedOrders:number};
  historyPeriod?:{days:60|90;start:string;end:string;quality:{unlinkedMovements:number;unlinkedDispatch:number;unlinkedOrders:number;unscoped?:number;affectedProductIds?:number[]}|null};
  turnover?:CapitalTurnoverRow[];
  totals:WarehouseCapitalTotals; bySource:Record<'warehouse'|'boutique',WarehouseCapitalTotals>;
}

export type CapitalRiskState='idle'|'slow'|'excess'|'new'|'replenished'|'other'|'unknown'
export type CapitalHistory={state:CapitalRiskState;opening:number|null;minimum:number|null;journalIssued:number|null;outflowUpper:number|null;additions:number|null;lastMovement:string|null;lastDispatch:string|null;averageQuantity?:number|null;availableDays?:number|null}

export type CapitalTurnoverRow={variantId:number;productId:number|null;product:string;category:string;currentQuantity:number;averageQuantity:number|null;issued:number|null}
