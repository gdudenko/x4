import { describe, expect, it } from 'vitest';
import type { SaveMap, SaveStation } from './save-map-model';
import { SaveTradeIndex } from './save-trade-index';
import type { StationNamer } from './station-name';

describe('SaveTradeIndex', () => {
	const station = (code: string, extra: Partial<SaveStation>): SaveStation => ({
		code,
		macro: 'station_gen_factory_base_01',
		owner: 'argon',
		sector: 'cluster_14_sector001',
		x: 0,
		z: 0,
		known: true,
		modules: [],
		...extra,
	});
	const namer = { name: (x: SaveStation) => `Station ${x.code}` } as StationNamer;
	const names = { owner: (id: string) => id.toUpperCase(), sector: () => 'Argon Prime' };
	const map: SaveMap = {
		sectors: [],
		playerShips: {},
		stations: [
			station('A', {
				offers: [
					{ ware: 'energycells', sell: true, price: 18, amount: 10 },
					{ ware: 'water', sell: false, price: 40, amount: 5 },
				],
			}),
			station('B', {
				offers: [
					{ ware: 'energycells', sell: true, price: 14, amount: 20 },
					{ ware: 'water', sell: false, price: 60, amount: 7, playerOnly: true },
				],
			}),
			station('HIDDEN', { known: false, offers: [{ ware: 'energycells', sell: true, price: 1, amount: 1 }] }),
			// an undiscovered station with no trade offers has no rows in any ware list
			station('EMPTY', { known: false }),
		],
	};

	it('lists sellers cheapest first and buyers highest price first', () => {
		const index = new SaveTradeIndex(map, namer, names);
		expect(index.forWare('energycells').sellers.map((x) => [x.id, x.price])).toEqual([
			['HIDDEN', 1],
			['B', 14],
			['A', 18],
		]);
		expect(index.forWare('energycells').buyers).toEqual([]);
		expect(index.forWare('water').buyers[0]).toEqual({
			id: 'B',
			station: 'Station B',
			owner: 'ARGON',
			sector: 'cluster_14_sector001',
			sectorName: 'Argon Prime',
			price: 60,
			amount: 7,
			playerOnly: true,
		});
	});

	it('includes undiscovered stations in the sellers and buyers of a ware', () => {
		const index = new SaveTradeIndex(map, namer, names);
		expect(index.forWare('energycells').sellers.map((x) => x.id)).toContain('HIDDEN');
		expect(index.forWare('energycells').sellers.find((x) => x.id === 'HIDDEN')).toMatchObject({
			station: 'Station HIDDEN',
			price: 1,
			amount: 1,
		});
	});

	it('gives empty lists for a ware no station trades', () => {
		expect(new SaveTradeIndex(map, namer, names).forWare('ore')).toEqual({ sellers: [], buyers: [] });
	});

	it('keeps rows without a price last when sorting', () => {
		const rows: SaveStation[] = [
			station('NO_PRICE', {
				offers: [{ ware: 'energycells', sell: true, price: undefined as unknown as number, amount: 5 }],
			}),
			station('CHEAP', { offers: [{ ware: 'energycells', sell: true, price: 10, amount: 5 }] }),
			station('DEAR', { offers: [{ ware: 'energycells', sell: true, price: 20, amount: 5 }] }),
		];
		const index = new SaveTradeIndex({ ...map, stations: rows }, namer, names);
		expect(index.forWare('energycells').sellers.map((x) => x.id)).toEqual(['CHEAP', 'DEAR', 'NO_PRICE']);
		expect(index.forWare('energycells').sellers[2].price).toBeUndefined();
	});
});
