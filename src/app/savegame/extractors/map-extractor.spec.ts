import { describe, expect, it } from 'vitest';
import { XmlExtractorRunner } from '../../core/xml/xml-extractor';
import { SaveMap } from '../map/save-map-model';
import { MAP_FIXTURE } from '../testdata/map-fixture';
import { MapExtractor } from './map-extractor';

function textStream(...chunks: string[]): ReadableStream<string> {
	return new ReadableStream<string>({
		start(controller) {
			chunks.forEach((chunk) => controller.enqueue(chunk));
			controller.close();
		},
	});
}

async function readMap(...chunks: string[]): Promise<SaveMap> {
	const results = await XmlExtractorRunner.run(textStream(...chunks), [new MapExtractor()]);
	return results['map'] as SaveMap;
}

describe('MapExtractor', () => {
	it('reads sector owner, contested and known', async () => {
		const map = await readMap(MAP_FIXTURE);
		expect(map.sectors).toEqual([
			{ id: 'cluster_409_sector001', owner: 'freesplit', contested: true, known: true },
		]);
	});

	it('adds the tempzone position to the station', async () => {
		const station = (await readMap(MAP_FIXTURE)).stations.find((s) => s.code === 'ACZ-528')!;
		expect(station).toMatchObject({
			macro: 'station_gen_factory_base_01',
			sector: 'cluster_409_sector001',
			x: -14,
			z: 24.3,
		});
		expect(station.zone).toBeUndefined();
		expect(station.product).toBe('smartchips');
	});

	it('places a station without position at its zone', async () => {
		const station = (await readMap(MAP_FIXTURE)).stations.find((s) => s.code === 'XUS-725')!;
		expect(station).toMatchObject({ x: 20, z: -30, state: 'construction', known: false });
		expect(station.zone).toBeUndefined();
	});

	it('keeps the predefined zone id for default zones', async () => {
		const station = (await readMap(MAP_FIXTURE)).stations.find((s) => s.code === 'HIB-700')!;
		expect(station).toMatchObject({ zone: 'zone004_cluster_409_sector001', x: 3, z: -4, product: 'energycells' });
	});

	it('reads naming ingredients and distinct modules', async () => {
		const stations = (await readMap(MAP_FIXTURE)).stations;
		const split = stations.find((s) => s.code === 'HIB-700')!;
		expect(split).toMatchObject({ name: '{20103,2001}', basename: '{20103,2001}' });
		expect(split.modules).toEqual(['prod_gen_energycells_01', 'dock_arg_m_01']);
		expect(stations.find((s) => s.code === 'ACZ-528')!.modules).toEqual([
			'pier_spl_harbor_01',
			'prod_gen_energycells_01',
		]);
		const player = stations.find((s) => s.code === 'PLR-001')!;
		expect(player).toMatchObject({ owner: 'player', nameIndex: 2, known: true, x: 55.6, z: -12.3 });
		expect('name' in player).toBe(false);
		expect('product' in player).toBe(false);
		expect(player.modules).toEqual([]);
	});

	it('counts the modules', async () => {
		const stations = (await readMap(MAP_FIXTURE)).stations;
		expect(stations.find((s) => s.code === 'HIB-700')!.moduleCounts).toEqual([2, 1]);
		expect(stations.find((s) => s.code === 'ACZ-528')!.moduleCounts).toEqual([2, 1]);
		expect('moduleCounts' in stations.find((s) => s.code === 'PLR-001')!).toBe(false);
	});

	it('reads the station own offers with an amount, ignoring trade deals of ships and reference prices', async () => {
		const stations = (await readMap(MAP_FIXTURE)).stations;
		expect(stations.find((s) => s.code === 'ACZ-528')!.offers).toEqual([
			{ ware: 'energycells', sell: false, price: 12.41, amount: 1377 },
			{ ware: 'smartchips', sell: true, price: 66.7, amount: 3762 },
			{ ware: 'majadust', sell: false, price: 412.85, amount: 154, playerOnly: true },
		]);
		expect(stations.filter((s) => s.offers)).toHaveLength(1);
	});

	it('reads the workforce per race', async () => {
		const stations = (await readMap(MAP_FIXTURE)).stations;
		expect(stations.find((s) => s.code === 'ACZ-528')!.workforce).toEqual({ split: 180, argon: 20 });
		expect('workforce' in stations.find((s) => s.code === 'HIB-700')!).toBe(false);
	});

	it('counts player ships per sector including docked ones', async () => {
		expect((await readMap(MAP_FIXTURE)).playerShips).toEqual({ cluster_409_sector001: [0, 1, 0, 1, 0] });
	});

	it('ignores build plots and job ships', async () => {
		const map = await readMap(MAP_FIXTURE);
		expect(map.stations).toHaveLength(4);
		expect(Object.keys(map.playerShips)).toEqual(['cluster_409_sector001']);
	});


	it('reads ship and station module build orders with the ship macro and installed equipment', async () => {
		const xml = MAP_FIXTURE.replace(
			'<jobs>',
			'<jobs><job id="fighter"><waiting><ship><component class="ship_m" macro="ship_par_m_corvette_01_a_macro" id="[0x7001]"><connections><connection connection="con_engine_01"><component class="engine" macro="engine_par_m_travel_01_mk1_macro" id="[0x7002]"/></connection><connection connection="con_shield_01"><component class="shieldgenerator" macro="shield_par_m_standard_02_mk1_macro" id="[0x7003]"/></connection></connections></component></ship></waiting></job>'
		)
			.replace(
				'<production endtime="39633.565" originalproduct="smartchips"/>',
				'<production endtime="39633.565" originalproduct="smartchips"/>' +
					'<buildtasks><inprogress><build type="buildship" builder="[0x5aca]" component="[0x7001]" faction="split" time="100">' +
					'<paint inventory="0"/></build></inprogress></buildtasks>'
			)
			.replace(
				'<component class="buildstorage" macro="buildstorage_gen_base_01_macro" connection="space" code="OSK-129" owner="freesplit" id="[0x58e2]">',
				'<component class="buildstorage" macro="buildstorage_gen_base_01_macro" connection="space" code="OSK-129" owner="freesplit" id="[0x58e2]">' +
					'<buildtasks><inprogress><build type="expand" builder="[0x58e2]" component="[0x5e28]" faction="freesplit" time="100">' +
					'<sequence><entry macro="prod_gen_hullparts_macro"/><entry macro="struct_arg_base_01_macro"/></sequence></build></inprogress></buildtasks>'
			);
		const map = await readMap(xml);
		const station = map.stations.find((s) => s.code === 'ACZ-528')!;
		// the ship component is a job ship; by its component id the build order gets the ship and its equipment
		expect(station.builds).toEqual([
			{
				type: 'buildship',
				state: 'building',
				macro: 'ship_par_m_corvette_01_a',
				equipment: ['engine_par_m_travel_01_mk1', 'shield_par_m_standard_02_mk1'],
			},
		]);
		const plot = map.stations.find((s) => s.code === 'OSK-129')!;
		expect(plot.owner).toBe('freesplit');
		expect(plot.builds).toEqual([
			{ type: 'expand', state: 'building', modules: ['prod_gen_hullparts', 'struct_arg_base_01'] },
		]);
	});

	it('gives the same result when fed in 7-character chunks', async () => {
		const chunks = MAP_FIXTURE.match(/[\s\S]{1,7}/g)!;
		expect(await readMap(...chunks)).toEqual(await readMap(MAP_FIXTURE));
	});
});
