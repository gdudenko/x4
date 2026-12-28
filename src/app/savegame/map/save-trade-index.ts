import type { SaveMap } from './save-map-model';
import type { StationNamer } from './station-name';

/** A station's offer of one ware. */
export interface SaveTradeRow {
	/** station code */
	id: string;
	station: string;
	owner: string;
	sector: string;
	sectorName: string;
	/** Cr; undefined when the save has no known price */
	price?: number;
	/** undefined when the save has no known amount */
	amount?: number;
	playerOnly: boolean;
}

export interface SaveWareTrade {
	/** cheapest first, rows without a price last */
	sellers: SaveTradeRow[];
	/** highest price first, rows without a price last */
	buyers: SaveTradeRow[];
}

/** Display names the index needs, already translated. */
export interface SaveTradeNames {
	owner(id: string): string;
	sector(id: string): string;
}

/**
 * The offers of every station of a save by ware, discovered or not. Loaded lazily with the save code it uses.
 * Stations without trade offers have no rows: the save does not say what they trade.
 */
export class SaveTradeIndex {
	private readonly byWare = new Map<string, SaveWareTrade>();

	constructor(map: SaveMap, namer: StationNamer, names: SaveTradeNames) {
		for (const station of map.stations) {
			if (!station.offers?.length) {
				continue;
			}
			const base = {
				id: station.code,
				station: namer.name(station),
				owner: names.owner(station.owner),
				sector: station.sector,
				sectorName: names.sector(station.sector),
			};
			for (const offer of station.offers) {
				const trade = this.trade(offer.ware);
				const row: SaveTradeRow = {
					...base,
					price: offer.price,
					amount: offer.amount,
					playerOnly: !!offer.playerOnly,
				};
				(offer.sell ? trade.sellers : trade.buyers).push(row);
			}
		}
		for (const trade of this.byWare.values()) {
			trade.sellers.sort(SaveTradeIndex.byPrice(1));
			trade.buyers.sort(SaveTradeIndex.byPrice(-1));
		}
	}

	/** The sellers and buyers of a ware; empty lists when no station trades it. */
	forWare(ware: string): SaveWareTrade {
		return this.byWare.get(ware) ?? { sellers: [], buyers: [] };
	}

	/** Orders rows by price; rows without a price go last in either direction. */
	private static byPrice(direction: 1 | -1): (a: SaveTradeRow, b: SaveTradeRow) => number {
		return (a, b) => {
			if (a.price == null) {
				return b.price == null ? 0 : 1;
			}
			if (b.price == null) {
				return -1;
			}
			return (a.price - b.price) * direction;
		};
	}

	private trade(ware: string): SaveWareTrade {
		let trade = this.byWare.get(ware);
		if (!trade) {
			trade = { sellers: [], buyers: [] };
			this.byWare.set(ware, trade);
		}
		return trade;
	}
}
