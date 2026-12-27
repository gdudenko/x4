import type { ParamMap, Params } from '@angular/router';
import { NumberRange, QueryParams } from '../shared/services/query-params';
import { STATION_TYPES } from '../shared/services/constants';
import { TradeShips } from './trade-ships';

/** The filter form of the trade routes page. */
export interface TradeRoutesModel {
	/** a ship id, an own ship key (`OwnShipList.key`) or `custom` */
	ship: string;
	/** custom ship: m³ of `cargoType` */
	cargo: number;
	cargoType: string;
	speed: number;
	charge: number;
	/** sector name, picked from a datalist */
	near: string;
	jumps: number;
	/** ware id; empty for all */
	ware: string;
	hideHostile: boolean;
	playerOnly: boolean;
	/** only the best route of every sell offer */
	bestPerOffer: boolean;
	/** only routes whose buyer needs the ware for construction */
	constructionOnly: boolean;
	/** `show` marks the illegal routes, `hide` leaves them out */
	illegal: string;
	/** seller faction id; empty for any */
	sellerFaction: string;
	/** buyer faction id; empty for any */
	buyerFaction: string;
	/** seller station type ids, comma separated; empty for any */
	sellerTypes: string;
	/** buyer station type ids, comma separated; empty for any */
	buyerTypes: string;
}

/** What the URL values are checked against. */
export interface TradeRouteLookups {
	ship(id: string): boolean;
	/** the name of a sector id, undefined when unknown */
	sectorName(id: string): string | undefined;
	/** the id of a sector name, undefined when unknown */
	sectorId(name: string): string | undefined;
	ware(id: string): boolean;
	faction(id: string): boolean;
}

/** Reads the trade routes filters from the URL query params and writes them back, leaving the defaults out. */
export class TradeRouteQuery {
	static readonly CUSTOM = 'custom';
	static readonly CARGO_TYPES = ['container', 'solid', 'liquid', 'condensate'];
	static readonly DEFAULTS: Readonly<TradeRoutesModel> = {
		ship: TradeRouteQuery.CUSTOM,
		cargo: TradeShips.CUSTOM.capacity['container'],
		cargoType: 'container',
		speed: TradeShips.CUSTOM.speed,
		charge: TradeShips.CUSTOM.charge,
		near: '',
		jumps: 3,
		ware: '',
		hideHostile: true,
		// shady offers are few, single deals; on by default they crowded the top of the list
		playerOnly: false,
		bestPerOffer: true,
		constructionOnly: false,
		illegal: 'show',
		sellerFaction: '',
		buyerFaction: '',
		sellerTypes: '',
		buyerTypes: '',
	};
	/** the values each number accepts */
	static readonly RANGES = {
		cargo: { min: 1 },
		speed: { min: 100 },
		charge: { min: 0 },
		jumps: { min: 0 },
	} satisfies Record<string, NumberRange>;

	static read(params: ParamMap, lookups: TradeRouteLookups): TradeRoutesModel {
		const defaults = TradeRouteQuery.DEFAULTS;
		const ship = QueryParams.known(params, 'ship', lookups.ship, defaults.ship);
		const custom = ship === defaults.ship;
		const number = (key: keyof typeof TradeRouteQuery.RANGES) =>
			QueryParams.number(params, key, TradeRouteQuery.RANGES[key], defaults[key]);
		return {
			ship,
			cargo: custom ? number('cargo') : defaults.cargo,
			cargoType: custom
				? QueryParams.oneOf(params, 'cargoType', TradeRouteQuery.CARGO_TYPES, defaults.cargoType)
				: defaults.cargoType,
			speed: custom ? number('speed') : defaults.speed,
			charge: custom ? number('charge') : defaults.charge,
			near: lookups.sectorName(params.get('near') ?? '') ?? '',
			jumps: number('jumps'),
			ware: QueryParams.known(params, 'ware', lookups.ware),
			hideHostile: params.get('hostile') !== '1',
			// before the default changed, `shady=0` turned them off: such links still do
			playerOnly: params.get('shady') === '1',
			bestPerOffer: params.get('best') !== '0',
			constructionOnly: params.get('building') === '1',
			illegal: params.get('illegal') === 'hide' ? 'hide' : defaults.illegal,
			sellerFaction: QueryParams.known(params, 'sellerFaction', lookups.faction, defaults.sellerFaction),
			buyerFaction: QueryParams.known(params, 'buyerFaction', lookups.faction, defaults.buyerFaction),
			sellerTypes: TradeRouteQuery.types(params.get('sellerTypes')),
			buyerTypes: TradeRouteQuery.types(params.get('buyerTypes')),
		};
	}

	/** Reads a comma separated list of station type ids, keeping known ones only, in the canonical order. */
	static types(value: string | null | undefined): string {
		const ids = new Set((value ?? '').split(',').filter(Boolean));
		return STATION_TYPES.filter((x) => ids.has(x.id))
			.map((x) => x.id)
			.join(',');
	}

	/** Every filter param, null for a default (so a merge removes it). */
	static write(model: TradeRoutesModel, lookups: TradeRouteLookups): Params {
		const defaults = TradeRouteQuery.DEFAULTS;
		const custom = model.ship === TradeRouteQuery.CUSTOM;
		const value = <K extends keyof TradeRoutesModel>(key: K, keep = true) =>
			keep ? QueryParams.unlessDefault(model[key], defaults[key]) : null;
		const near = lookups.sectorId(model.near);
		return {
			ship: value('ship'),
			cargo: value('cargo', custom),
			cargoType: value('cargoType', custom),
			speed: value('speed', custom),
			charge: value('charge', custom),
			near: near ?? null,
			jumps: value('jumps', !!near),
			ware: value('ware'),
			hostile: model.hideHostile ? null : '1',
			shady: model.playerOnly ? '1' : null,
			best: model.bestPerOffer ? null : '0',
			building: model.constructionOnly ? '1' : null,
			illegal: value('illegal'),
			sellerFaction: value('sellerFaction'),
			buyerFaction: value('buyerFaction'),
			sellerTypes: value('sellerTypes'),
			buyerTypes: value('buyerTypes'),
		};
	}

	/** The model with the numbers below their minimum (or not numbers) back at their defaults. */
	static clean(model: TradeRoutesModel): TradeRoutesModel {
		return QueryParams.clean(model, TradeRouteQuery.RANGES, TradeRouteQuery.DEFAULTS);
	}
}
