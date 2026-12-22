import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq } from 'drizzle-orm';
import { createDatabaseContext } from '../db/index.js';
import { runMigrations } from '../db/migrations.js';
import {
  areas,
  clients,
  components,
  equipments,
  fieldActivities,
  operationalUnits,
  tags,
  users,
} from '../db/schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(path.resolve(__dirname, '../../.env'));
} catch {
  // ignore if env already provided
}

interface PlantItem {
  areaCode: string;
  tag: string;
  equipamento: string;
  atualCap: string;
  atualDim: string;
  f21Cap: string;
  f21Pot: string;
  f21Dim: string;
  f21Obs: string;
  f40Cap: string;
  f40Pot: string;
  f40Dim: string;
  f40Obs: string;
}

const PLANT_AREAS = [
  { code: 'AREA-24', name: 'ÁREA 24 - BRITAGEM PRIMÁRIA' },
  { code: 'AREA-25', name: 'ÁREA 25 - BRITAGEM E PENEIRAMENTO' },
  { code: 'AREA-26', name: 'ÁREA 26 - MISTURA E RECUPERAÇÃO' },
  { code: 'AREA-28', name: 'ÁREA 28 - PREPARAÇÃO E BENEFICIAMENTO' },
  { code: 'AREA-30', name: 'ÁREA 30 - PILHAS DE ESTOCAGEM DE PRODUTOS' },
  { code: 'AREA-41', name: 'ÁREA 41 - CONCENTRAÇÃO DE FINOS' },
  { code: 'PATIO-MIN', name: 'Pátio de Minério' },
  { code: 'CARREG-01', name: 'Carregamento' },
];

const PLANT_ITEMS: PlantItem[] = [
  // ÁREA 24 - BRITAGEM PRIMÁRIA
  { areaCode: 'AREA-24', tag: '24-4111', equipamento: 'Transportador de Correia', atualCap: '3325 t/h', atualDim: '54" x 201,3m', f21Cap: '4712 t/h', f21Pot: '300 HP', f21Dim: '54" x 201,3m', f21Obs: 'repotenciado', f40Cap: '4712 t/h', f40Pot: '200 HP', f40Dim: '54" x 124,2m', f40Obs: 'repotenciado / reduzido' },
  { areaCode: 'AREA-24', tag: '24-TC-200', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '4712 t/h', f40Pot: '2x500 HP', f40Dim: '54" x 135,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-24', tag: '24-TC-201', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5745 t/h', f40Pot: '100 HP', f40Dim: '72" x 33,3m', f40Obs: 'novo' },
  { areaCode: 'AREA-24', tag: '24-TC-202', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5745 t/h', f40Pot: '2x400 HP', f40Dim: '60" x 100,3m', f40Obs: 'novo' },
  { areaCode: 'AREA-24', tag: '24-4231', equipamento: 'Alimentador de Esteira', atualCap: '3325 t/h', atualDim: '2,2m x 5,3m', f21Cap: '5100 t/h', f21Pot: '150 HP', f21Dim: '2,2m x 5,3m', f21Obs: 'repotenciado', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: '-' },
  { areaCode: 'AREA-24', tag: '24-AE-201', equipamento: 'Alimentador de Esteira', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5745 t/h', f40Pot: '2 x 200 HP', f40Dim: '2,4m x 14,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-24', tag: '24-SL-201', equipamento: 'Silo Metálico de Alimentação do Rom', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '360 t', f40Pot: '-', f40Dim: '-', f40Obs: 'novo' },
  { areaCode: 'AREA-24', tag: '24-EST-01', equipamento: 'Prédios e Estruturas - Britagem Nova', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: 'novo' },

  // ÁREA 25 - BRITAGEM E PENEIRAMENTO
  { areaCode: 'AREA-25', tag: '25-4112', equipamento: 'Transportador de Correia', atualCap: '1456 t/h', atualDim: '54" x 138,0m', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '3509 t/h', f40Pot: '400 HP', f40Dim: '54" x 145,2m', f40Obs: 'repotenciado / ampliado' },
  { areaCode: 'AREA-25', tag: '25-4113', equipamento: 'Transportador de Correia', atualCap: '1456 t/h', atualDim: '54" x 108,0m', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '3509 t/h', f40Pot: '400 HP', f40Dim: '54" x 108,0m', f40Obs: 'repotenciado' },
  { areaCode: 'AREA-25', tag: '25-4114', equipamento: 'Transportador de Correia com Tripper (25-3714)', atualCap: '2980 t/h', atualDim: '54" x 33,3m', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '3509 t/h', f40Pot: '150 HP', f40Dim: '54" x 39,3m', f40Obs: 'repotenciado / ampliado' },
  { areaCode: 'AREA-25', tag: '25-4115', equipamento: 'Transportador de Correia', atualCap: '3325 t/h', atualDim: '54" x 52,2m', f21Cap: '4712 t/h', f21Pot: '100 HP', f21Dim: '54" x 52,2m', f21Obs: 'repot./troca rol.45°', f40Cap: '10100 t/h', f40Pot: '300 HP', f40Dim: '72" x 52,2m', f40Obs: 'novo (substituição)' },
  { areaCode: 'AREA-25', tag: '25-4172', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '30" x 46,8m', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '-', f40Pot: '-', f40Dim: '30" x 46,8m', f40Obs: 'acréscimo seção impacto' },
  { areaCode: 'AREA-25', tag: '25-TC-201', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '10100 t/h', f40Pot: '400 HP', f40Dim: '72" x 101,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-25', tag: '25-TC-204', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '10100 t/h', f40Pot: '2x800 HP', f40Dim: '72" x 138,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-25', tag: '25-AC-201', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5050 t/h', f40Pot: '150 HP', f40Dim: '84" x 13,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-25', tag: '25-AC-202', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5050 t/h', f40Pot: '150 HP', f40Dim: '84" x 13,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-25', tag: '25-AC-203', equipamento: 'Alimentador de Correia', atualCap: '780 t/h', atualDim: '84" x 4,6m', f21Cap: '780 t/h', f21Pot: '20 HP', f21Dim: '84" x 4,6m', f21Obs: 'TAG: 25-AC-202', f40Cap: '780 t/h', f40Pot: '50 HP', f40Dim: '84" x 4,6m', f40Obs: 'relocado / retagueado' },
  { areaCode: 'AREA-25', tag: '25-AE-201', equipamento: 'Alimentador de Esteira', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5745 t/h', f40Pot: '100 HP', f40Dim: '2,4m x 4,5m', f40Obs: 'novo' },
  { areaCode: 'AREA-25', tag: '25-AE-202', equipamento: 'Alimentador de Esteira', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5745 t/h', f40Pot: '100 HP', f40Dim: '2,4m x 4,5m', f40Obs: 'novo' },
  { areaCode: 'AREA-25', tag: '25-AE-203', equipamento: 'Alimentador de Esteira', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5745 t/h', f40Pot: '100 HP', f40Dim: '2,4m x 4,5m', f40Obs: 'novo' },
  { areaCode: 'AREA-25', tag: '25-2513', equipamento: 'Silo Metálico de Alimentação Britagem Secundária', atualCap: '120 t', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '400 t', f40Pot: '-', f40Dim: '-', f40Obs: 'ampliado' },
  { areaCode: 'AREA-25', tag: '25-2514', equipamento: 'Silo Metálico de Alimentação Britagem Secundária', atualCap: '3x150 t', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '4x150 t', f40Pot: '-', f40Dim: '-', f40Obs: 'ampliado' },
  { areaCode: 'AREA-25', tag: '25-EST-01', equipamento: 'Prédios e Estruturas - Ampliação', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: 'novo' },

  // ÁREA 26 - MISTURA E RECUPERAÇÃO
  { areaCode: 'AREA-26', tag: '26-4116', equipamento: 'Transportador de Correia', atualCap: '3325 t/h', atualDim: '54" x 108,3m', f21Cap: '4700 t/h', f21Pot: '2 x 125 HP', f21Dim: '54" x 108,3m', f21Obs: 'repotenciado', f40Cap: '10100 t/h', f40Pot: '500 HP', f40Dim: '72" x 109,0m', f40Obs: 'novo (substituição)' },
  { areaCode: 'AREA-26', tag: '26-4121', equipamento: 'Transportador de Correia com Tripper (26-3711)', atualCap: '3325 t/h', atualDim: '54" x 372,2m', f21Cap: '4710 t/h', f21Pot: '600 HP', f21Dim: '54" x 372,2m', f21Obs: 'repotenciado', f40Cap: '10100 t/h', f40Pot: '2x600 HP', f40Dim: '72" x 372,2m', f40Obs: 'novo (substituição)' },
  { areaCode: 'AREA-26', tag: '26-4122', equipamento: 'Transportador de Correia com Tripper (26-3712)', atualCap: '3325 t/h', atualDim: '54" x 372,2m', f21Cap: '4710 t/h', f21Pot: '600 HP', f21Dim: '54" x 372,2m', f21Obs: 'repotenciado', f40Cap: '10100 t/h', f40Pot: '2x600 HP', f40Dim: '72" x 372,2m', f40Obs: 'novo (substituição)' },
  { areaCode: 'AREA-26', tag: '26-4123', equipamento: 'Transportador de Correia', atualCap: '2215 t/h', atualDim: '54" x 198,8m', f21Cap: '5570 t/h', f21Pot: '2 x 125 HP', f21Dim: '54" x 198,8m', f21Obs: 'repotenciado', f40Cap: '11165 t/h', f40Pot: '500 HP', f40Dim: '72" x 198,8m', f40Obs: 'novo (substituição)' },
  { areaCode: 'AREA-26', tag: '26-MO-201', equipamento: 'Moega Móvel, Silo e Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '1428 t/h', f21Pot: '2 x 30 HP', f21Dim: '54" x 12,5m', f21Obs: 'novo', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: '-' },
  { areaCode: 'AREA-26', tag: '26-EST-01', equipamento: 'Prédios, Fechamentos e Estruturas', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: 'novo' },

  // ÁREA 28 - PREPARAÇÃO E BENEFICIAMENTO
  { areaCode: 'AREA-28', tag: '28-3715', equipamento: 'Transportador de Correia Móvel / Reversível', atualCap: '3290 t/h', atualDim: '54" x 24,0m', f21Cap: '11298 t/h', f21Pot: '200 HP', f21Dim: '72" x 24,5m', f21Obs: 'novo (substituição)', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: '-' },
  { areaCode: 'AREA-28', tag: '28-4124', equipamento: 'Transportador de Correia', atualCap: '3290 t/h', atualDim: '54" x 136,6m', f21Cap: '5649 t/h', f21Pot: '700 HP', f21Dim: '54" x 136,6m', f21Obs: 'repotenciado', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: '-' },
  { areaCode: 'AREA-28', tag: '28-4125', equipamento: 'Transportador de Correia', atualCap: '1075 t/h', atualDim: '30" x 39,0m', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '1725 t/h', f40Pot: '100 HP', f40Dim: '36" x 90,3m', f40Obs: 'novo (substituição)' },
  { areaCode: 'AREA-28', tag: '28-4126', equipamento: 'Transportador de Correia', atualCap: '1075 t/h', atualDim: '30" x 84,3m', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '1725 t/h', f40Pot: '100 HP', f40Dim: '30" x 84,3m', f40Obs: 'repotenciado/troca rol.45°' },
  { areaCode: 'AREA-28', tag: '28-4127', equipamento: 'Transportador de Correia', atualCap: '1075 t/h', atualDim: '30" x 72,5m', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '1725 t/h', f40Pot: '200 HP', f40Dim: '30" x 72,5m', f40Obs: 'repotenciado/troca rol.45°' },
  { areaCode: 'AREA-28', tag: '28-4128', equipamento: 'Transportador de Correia com Tripper', atualCap: '1075 t/h', atualDim: '30" x 103,0m', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '1725 t/h', f40Pot: '200 HP', f40Dim: '30" x 103,0m', f40Obs: 'repotenciado/troca rol.45°' },
  { areaCode: 'AREA-28', tag: '28-4129', equipamento: 'Transportador de Correia', atualCap: '1075 t/h', atualDim: '30" x 32,0m', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '1725 t/h', f40Pot: '125 HP', f40Dim: '30" x 71,1m', f40Obs: 'repotenciado/troca rol.45°' },
  { areaCode: 'AREA-28', tag: '28-4131', equipamento: 'Transportador de Correia', atualCap: '800 t/h', atualDim: '30" x 45,2m', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '1386 t/h', f40Pot: '100 HP', f40Dim: '30" x 94,4m', f40Obs: 'repot/ampl/rol 45°/parte nova' },
  { areaCode: 'AREA-28', tag: '28-4135', equipamento: 'Transportador de Correia', atualCap: '1340 t/h', atualDim: '42" x 90,5m', f21Cap: '1900 t/h', f21Pot: '75 HP', f21Dim: '42" x 90,5m', f21Obs: 'repotenciado', f40Cap: '898 t/h', f40Pot: '30 HP', f40Dim: '42" x 102,1m', f40Obs: 'ampliado' },
  { areaCode: 'AREA-28', tag: '28-TC-201', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5649 t/h', f40Pot: '800 HP', f40Dim: '60" x 163,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-TC-202', equipamento: 'Transportador de Correia Móvel / Reversível', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '11298 t/h', f40Pot: '200 HP', f40Dim: '72" x 24,5m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-TC-203', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '11165 t/h', f40Pot: '800 HP', f40Dim: '72" x 66,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-TC-204', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '11098 t/h', f40Pot: '2 x 500 HP', f40Dim: '72" x 74,8m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-TC-211', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '1027 t/h', f21Pot: '50 HP', f21Dim: '30" x 41,1m', f21Obs: 'novo', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: '-' },
  { areaCode: 'AREA-28', tag: '28-TC-211A', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '200 t/h', f21Pot: '7,5 HP', f21Dim: '16" x 5,0 m', f21Obs: 'novo', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: '-' },
  { areaCode: 'AREA-28', tag: '28-TC-212', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '2410 t/h', f40Pot: '75 HP', f40Dim: '42" x 53,2m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-TC-213A', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '2410 t/h', f40Pot: '200 HP', f40Dim: '42" x 72,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-TC-213B', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '3830 t/h', f40Pot: '400 HP', f40Dim: '48" x 42,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-TC-214', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '1386 t/h', f40Pot: '75 HP', f40Dim: '36" x 107,5m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-TC-215', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '1423 t/h', f40Pot: '50 HP', f40Dim: '36" x 70,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-TC-217', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '1423 t/h', f40Pot: '125 HP', f40Dim: '36" x 91,4m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-TC-218', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5649 t/h', f40Pot: '50 HP', f40Dim: '84" x 10,5m', f40Obs: '-' },
  { areaCode: 'AREA-28', tag: '28-TC-218A', equipamento: 'Transportador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '3830 t/h', f40Pot: '75 HP', f40Dim: '48" x 128,0m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-AC-201', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '706 t/h', f40Pot: '30 HP', f40Dim: '54" x 6,3m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-AC-202', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '706 t/h', f40Pot: '30 HP', f40Dim: '54" x 6,3m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-AC-203', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '706 t/h', f40Pot: '30 HP', f40Dim: '54" x 6,3m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-AC-204', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '706 t/h', f40Pot: '30 HP', f40Dim: '54" x 6,3m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-AC-205', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '706 t/h', f40Pot: '30 HP', f40Dim: '54" x 6,3m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-AC-206', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '706 t/h', f40Pot: '30 HP', f40Dim: '54" x 6,3m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-AC-207', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '706 t/h', f40Pot: '30 HP', f40Dim: '54" x 6,3m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-AC-208', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '706 t/h', f40Pot: '30 HP', f40Dim: '54" x 6,3m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-AC-209A', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5614 t/h', f40Pot: '100 HP', f40Dim: '84" x 4,8m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-AC-209B', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '5614 t/h', f40Pot: '100 HP', f40Dim: '84" x 4,8m', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-2515', equipamento: 'Silo Metálico da Classificação (8 módulos)', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '8 x 100 t', f40Pot: '-', f40Dim: '-', f40Obs: 'novo (ampliado)' },
  { areaCode: 'AREA-28', tag: '28-SI-201', equipamento: 'Silo Metálico para Transferência', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: 'novo' },
  { areaCode: 'AREA-28', tag: '28-EST-01', equipamento: 'Prédios, Fecham., Estrut. e Chutes das Peneiras', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: '-', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: 'novo' },

  // ÁREA 30 - PILHAS DE ESTOCAGEM DE PRODUTOS
  { areaCode: 'AREA-30', tag: '30-4170', equipamento: 'Transportador de Correia', atualCap: '1550 t/h', atualDim: '42" x 57,3m', f21Cap: '2880 t/h', f21Pot: '125 HP', f21Dim: '42" x 57,3m', f21Obs: 'repotenciado', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: 'desativado' },
  { areaCode: 'AREA-30', tag: '30-AC-4146', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '960 t/h', f21Pot: '15 HP', f21Dim: '42" x 2,8 m', f21Obs: 'novo', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: 'desativado' },
  { areaCode: 'AREA-30', tag: '30-AC-4147', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '960 t/h', f21Pot: '15 HP', f21Dim: '42" x 2,8 m', f21Obs: 'novo', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: 'desativado' },
  { areaCode: 'AREA-30', tag: '30-AC-4148', equipamento: 'Alimentador de Correia', atualCap: '-', atualDim: '-', f21Cap: '960 t/h', f21Pot: '15 HP', f21Dim: '42" x 2,8 m', f21Obs: 'novo', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: 'desativado' },

  // ÁREA 41 - CONCENTRAÇÃO DE FINOS
  { areaCode: 'AREA-41', tag: '41-EST-01', equipamento: 'Prédios, Fechamentos e Estruturas', atualCap: '-', atualDim: '-', f21Cap: '-', f21Pot: '-', f21Dim: '-', f21Obs: 'novo', f40Cap: '-', f40Pot: '-', f40Dim: '-', f40Obs: '-' },
];

function parseDim(dim: string): { widthMm: number | null; lengthM: number | null } {
  if (!dim || dim === '-') return { widthMm: null, lengthM: null };
  let widthMm: number | null = null;
  let lengthM: number | null = null;
  const inchMatch = dim.match(/(\d+(?:[.,]\d+)?)\s*"/);
  if (inchMatch) {
    widthMm = Math.round(Number(inchMatch[1].replace(',', '.')) * 25.4);
  } else {
    const meterWMatch = dim.match(/^(\d+(?:[.,]\d+)?)\s*m/i);
    if (meterWMatch) {
      widthMm = Math.round(Number(meterWMatch[1].replace(',', '.')) * 1000);
    }
  }
  const lenMatch = dim.match(/x\s*(\d+(?:[.,]\d+)?)\s*m/i);
  if (lenMatch) {
    lengthM = Number(lenMatch[1].replace(',', '.'));
  }
  return { widthMm, lengthM };
}

function extractWidthInches(dim: string): string {
  if (!dim || dim === '-') return '-';
  const inchMatch = dim.match(/(\d+(?:[.,]\d+)?\s*")/);
  if (inchMatch) return inchMatch[1].replace(/\s+/g, '');
  const mMatch = dim.match(/^(\d+(?:[.,]\d+)?\s*m)/i);
  if (mMatch) return mMatch[1].replace(/\s+/g, '');
  return '-';
}

async function run() {
  const ctx = await createDatabaseContext();
  await runMigrations(ctx);
  const { db } = ctx;
  console.log(`[Import] Conectado ao banco (${ctx.mode}). Atualizando CSN — Casa de Pedra (${PLANT_ITEMS.length} itens)...`);

  try {
    // 1. Ensure Client CSN exists (update existing CNPJ 00000000000140 if created previously)
    const cnpj = '00000000000140';
    let [client] = await db.select().from(clients).where(eq(clients.cnpj, cnpj));
    if (!client) {
      [client] = await db
        .insert(clients)
        .values({
          legalName: 'Companhia Siderúrgica Nacional — CSN Mineração S.A.',
          tradeName: 'CSN',
          cnpj,
          segment: 'Mineração',
          active: true,
        })
        .returning();
      console.log(`[Import] Cliente criado: ${client.tradeName}`);
    } else {
      [client] = await db
        .update(clients)
        .set({
          legalName: 'Companhia Siderúrgica Nacional — CSN Mineração S.A.',
          tradeName: 'CSN',
          segment: 'Mineração',
          updatedAt: new Date(),
        })
        .where(eq(clients.id, client.id))
        .returning();
      console.log(`[Import] Cliente atualizado para: ${client.tradeName}`);
    }

    // 2. Ensure Operational Unit Casa de Pedra exists
    const unitCode = 'UNI-40MTPA';
    let [unit] = await db
      .select()
      .from(operationalUnits)
      .where(and(eq(operationalUnits.clientId, client.id), eq(operationalUnits.code, unitCode)));
    if (!unit) {
      [unit] = await db
        .insert(operationalUnits)
        .values({
          clientId: client.id,
          name: 'Casa de Pedra',
          code: 'CP-01',
          city: 'Congonhas',
          state: 'MG',
          active: true,
        })
        .returning();
      console.log(`[Import] Unidade criada: ${unit.code} - ${unit.name}`);
    } else {
      [unit] = await db
        .update(operationalUnits)
        .set({
          name: 'Casa de Pedra',
          code: 'CP-01',
          city: 'Congonhas',
          state: 'MG',
          updatedAt: new Date(),
        })
        .where(eq(operationalUnits.id, unit.id))
        .returning();
      console.log(`[Import] Unidade atualizada para: ${unit.code} - ${unit.name}`);
    }

    // Fallback check if already renamed to CP-01 in a previous run
    if (!unit) {
      [unit] = await db
        .select()
        .from(operationalUnits)
        .where(and(eq(operationalUnits.clientId, client.id), eq(operationalUnits.code, 'CP-01')));
    }

    // Ensure sibling CSN units (Pires, Arcos, Volta Redonda) & sibling mining clients (VALE, AngloGold, GERDAU)
    const extraUnits = [
      { code: 'PIRES-01', name: 'Pires', city: 'Ouro Preto', state: 'MG' },
      { code: 'ARCOS-01', name: 'Arcos', city: 'Arcos', state: 'MG' },
      { code: 'VR-01', name: 'Volta Redonda', city: 'Volta Redonda', state: 'RJ' },
    ];
    for (const eu of extraUnits) {
      const [found] = await db
        .select()
        .from(operationalUnits)
        .where(and(eq(operationalUnits.clientId, client.id), eq(operationalUnits.code, eu.code)));
      if (!found) {
        await db.insert(operationalUnits).values({ clientId: client.id, ...eu, active: true });
      }
    }

    const extraClients = [
      { tradeName: 'VALE', legalName: 'Vale S.A.', cnpj: '33592510000154', segment: 'Mineração' },
      { tradeName: 'AngloGold', legalName: 'AngloGold Ashanti Mineração S.A.', cnpj: '18565382000166', segment: 'Mineração' },
      { tradeName: 'GERDAU', legalName: 'Gerdau Açominas S.A.', cnpj: '17227422000105', segment: 'Siderurgia' },
    ];
    for (const ec of extraClients) {
      const [found] = await db.select().from(clients).where(eq(clients.cnpj, ec.cnpj));
      if (!found) {
        await db.insert(clients).values({ ...ec, active: true });
      }
    }

    // 3. Ensure all Areas exist
    const existingAreas = await db.select().from(areas).where(eq(areas.unitId, unit.id));
    const areaIdByCode = new Map<string, string>(existingAreas.map((a) => [a.code, a.id]));
    for (const a of PLANT_AREAS) {
      if (!areaIdByCode.has(a.code)) {
        const [areaRow] = await db
          .insert(areas)
          .values({ unitId: unit.id, code: a.code, name: a.name })
          .returning();
        areaIdByCode.set(a.code, areaRow.id);
      }
    }
    console.log(`[Import] ${areaIdByCode.size} áreas garantidas.`);

    const [adminUser] = await db.select().from(users);
    const executorId = adminUser?.id;

    // Preload existing TAGs & Equipments for fast batch processing
    const allUnitTags = await db.select().from(tags).where(eq(tags.unitId, unit.id));
    const tagByCode = new Map(allUnitTags.map((t) => [t.code, t]));
    const allUnitEqs = await db.select().from(equipments).where(eq(equipments.unitId, unit.id));
    const eqsByTagId = new Map<string, typeof allUnitEqs>();
    for (const eqRow of allUnitEqs) {
      const arr = eqsByTagId.get(eqRow.tagId) ?? [];
      arr.push(eqRow);
      eqsByTagId.set(eqRow.tagId, arr);
    }

    // 4. Upsert all 71 TAGs + linked Equipment + initial Component Cycle
    let tagsCreated = 0;
    let tagsUpdated = 0;
    let eqsCreated = 0;

    for (const item of PLANT_ITEMS) {
      const areaId = areaIdByCode.get(item.areaCode)!;
      const bestDim = item.f40Dim !== '-' ? item.f40Dim : item.f21Dim !== '-' ? item.f21Dim : item.atualDim;
      const bestCap = item.f40Cap !== '-' ? item.f40Cap : item.f21Cap !== '-' ? item.f21Cap : item.atualCap;
      const parsed = parseDim(bestDim);
      const is24_4111 = item.tag === '24-4111';
      const widthMm = parsed.widthMm;
      const lengthM = is24_4111 ? 200 : parsed.lengthM;
      const isDeactivated = item.f40Obs.toLowerCase().includes('desativado');
      const condition = isDeactivated ? 'DESATIVADO' : 'NORMAL';
      const isConveyorOrFeeder =
        item.equipamento.toLowerCase().includes('transportador') ||
        item.equipamento.toLowerCase().includes('alimentador') ||
        item.equipamento.toLowerCase().includes('moega');

      const specs = {
        tipoEquipamento: item.equipamento,
        larguraPolegadas: extractWidthInches(bestDim),
        comprimentoMetros: lengthM ? `${lengthM}` : '-',
        carcaca: isConveyorOrFeeder ? 'Lona' : '-',
        capacidade: is24_4111 ? '4.000 t/h' : bestCap,
        situacaoAtual: {
          capProj: item.atualCap,
          largComp: item.atualDim,
        },
        fase21Mtpa: {
          capProj: item.f21Cap,
          potencia: item.f21Pot,
          largComp: item.f21Dim,
          observacao: item.f21Obs,
        },
        fase40Mtpa: {
          capProj: item.f40Cap,
          potencia: item.f40Pot,
          largComp: item.f40Dim,
          observacao: item.f40Obs,
        },
      };

      let tagRow = tagByCode.get(item.tag);

      if (!tagRow) {
        [tagRow] = await db
          .insert(tags)
          .values({
            clientId: client.id,
            unitId: unit.id,
            areaId,
            code: item.tag,
            name: `${item.tag} — ${item.equipamento}`,
            conveyorName: item.equipamento,
            beltWidthMm: widthMm,
            conveyorLengthMeters: lengthM,
            beltSpeedMs: isConveyorOrFeeder ? 3.5 : null,
            dailyOperatingHours: is24_4111 ? 20 : 18,
            transportedMaterial: 'Minério de Ferro',
            beltCondition: condition,
            technicalSpecsJson: specs,
          })
          .returning();
        tagsCreated++;
      } else {
        [tagRow] = await db
          .update(tags)
          .set({
            areaId,
            name: `${item.tag} — ${item.equipamento}`,
            conveyorName: item.equipamento,
            beltWidthMm: widthMm,
            conveyorLengthMeters: lengthM,
            beltSpeedMs: isConveyorOrFeeder ? 3.5 : tagRow.beltSpeedMs,
            dailyOperatingHours: is24_4111 ? 20 : tagRow.dailyOperatingHours ?? 18,
            beltCondition: condition,
            technicalSpecsJson: specs,
            updatedAt: new Date(),
          })
          .where(eq(tags.id, tagRow.id))
          .returning();
        tagsUpdated++;
      }

      // Special case: TAG 24-4111 matches the exact example from user's screens (PC10 x6, PU12 x10, Limpador (em V) V x1 + wear history)
      if (is24_4111) {
        const existing24 = eqsByTagId.get(tagRow.id) ?? [];
        const hasExactModel =
          existing24.some((e) => e.model === 'PC10') &&
          existing24.some((e) => e.model === 'PU12') &&
          existing24.some((e) => e.model === 'V');
        if (!hasExactModel) {
          for (const oldEq of existing24) {
            await db.delete(equipments).where(eq(equipments.id, oldEq.id));
          }
          const imaItems = [
            { equipmentType: 'Raspador Primário', model: 'PC10', pos: 'PRIMARIO', qty: 6, mat: 'Poliuretano / Carbeto', rem: 76, notes: 'Tambor de descarga' },
            { equipmentType: 'Raspador Secundário', model: 'PU12', pos: 'SECUNDARIO', qty: 10, mat: 'Poliuretano', rem: 88, notes: 'Após o primário' },
            { equipmentType: 'Limpador (em V)', model: 'V', pos: 'RETORNO_V', qty: 1, mat: 'Poliuretano', rem: 92, notes: 'Retorno da correia' },
          ];
          for (const ima of imaItems) {
            const lastInspDate = new Date('2026-12-16T10:00:00Z');
            const [eqRow] = await db
              .insert(equipments)
              .values({
                clientId: client.id,
                unitId: unit.id,
                areaId,
                tagId: tagRow.id,
                manufacturer: 'IMA',
                model: ima.model,
                equipmentType: ima.equipmentType,
                scraperType: ima.equipmentType,
                scraperPosition: ima.pos,
                beltWidthMm: widthMm,
                beltSpeedMs: 3.5,
                transportedMaterial: 'Minério de Ferro',
                bladeModel: ima.model,
                bladeMaterial: ima.mat,
                bladeQuantity: ima.qty,
                installedAt: new Date('2026-09-15T12:00:00Z'),
                supplyMode: 'VENDA',
                operationalCondition: 'NORMAL',
                currentRemainingPercent: ima.rem,
                expectedBladeLifeHours: 3000,
                inspectionIntervalDays: 14,
                lastInspectionAt: lastInspDate,
                notes: ima.notes,
              })
              .returning();

            if (ima.model === 'PC10') {
              // Seed 10 closed cycles matching the historical table + active Cycle #11
              const historicalCycles = [
                { cycle: 1, inst: '2024-03-15', rem: '2024-06-14', hours: 1170 },
                { cycle: 2, inst: '2024-06-14', rem: '2024-09-11', hours: 1165 },
                { cycle: 3, inst: '2024-09-11', rem: '2024-12-09', hours: 1180 },
                { cycle: 4, inst: '2024-12-09', rem: '2025-03-12', hours: 1175 },
                { cycle: 5, inst: '2025-03-12', rem: '2025-06-10', hours: 1210 },
                { cycle: 6, inst: '2025-06-10', rem: '2025-09-17', hours: 1160 },
                { cycle: 7, inst: '2025-09-17', rem: '2025-12-15', hours: 1190 },
                { cycle: 8, inst: '2025-12-15', rem: '2026-03-20', hours: 1210 },
                { cycle: 9, inst: '2026-03-20', rem: '2026-06-18', hours: 1185 },
                { cycle: 10, inst: '2026-06-18', rem: '2026-09-15', hours: 1200 },
              ];
              for (const hc of historicalCycles) {
                const d1 = new Date(`${hc.inst}T12:00:00Z`);
                const d2 = new Date(`${hc.rem}T12:00:00Z`);
                await db.insert(components).values({
                  equipmentId: eqRow.id,
                  clientId: client.id,
                  componentType: 'RASPADOR PRIMÁRIO',
                  manufacturer: 'IMA',
                  model: 'PC10',
                  material: ima.mat,
                  quantity: 6,
                  cycleNumber: hc.cycle,
                  installedAt: d1,
                  removedAt: d2,
                  recordedOperatingHours: hc.hours,
                  calendarDays: Math.round((d2.getTime() - d1.getTime()) / 86400_000),
                  expectedLifeHours: 1200,
                  initialThicknessMm: 100,
                  currentThicknessMm: 40,
                  remainingConditionPercent: 0,
                  failureMode: 'Programada',
                  status: 'SUBSTITUIDO',
                });
              }

              // Active Cycle #11
              await db.insert(components).values({
                equipmentId: eqRow.id,
                clientId: client.id,
                componentType: 'RASPADOR PRIMÁRIO',
                manufacturer: 'IMA',
                model: 'PC10',
                material: ima.mat,
                quantity: 6,
                cycleNumber: 11,
                installedAt: new Date('2026-09-15T12:00:00Z'),
                recordedOperatingHours: 1200,
                expectedLifeHours: 3000,
                initialThicknessMm: 100,
                currentThicknessMm: 76,
                remainingConditionPercent: 76,
                status: 'ATIVO',
              });

              if (executorId) {
                await db.insert(fieldActivities).values({
                  executorUserId: executorId,
                  clientId: client.id,
                  unitId: unit.id,
                  areaId,
                  tagId: tagRow.id,
                  equipmentId: eqRow.id,
                  activityType: 'INSPECAO',
                  startedAt: new Date('2026-12-16T09:30:00Z'),
                  finishedAt: lastInspDate,
                  durationMinutes: 30,
                  remainingConditionPercent: 76,
                  operatingHoursAtEvent: 1200,
                  measurementsJson: { espessura_mm: 76, espessura_inicial_mm: 100 },
                  technicalNotes: 'Inspeção periódica: desgaste uniforme de 24% (76 mm restantes). Condição adequada.',
                  recommendations: 'Manter acompanhamento quinzenal.',
                  status: 'CONCLUIDA',
                });
              }
            } else {
              await db.insert(components).values({
                equipmentId: eqRow.id,
                clientId: client.id,
                componentType: ima.equipmentType.toUpperCase(),
                manufacturer: 'IMA',
                model: ima.model,
                material: ima.mat,
                quantity: ima.qty,
                cycleNumber: 1,
                installedAt: new Date('2026-09-15T12:00:00Z'),
                recordedOperatingHours: 600,
                expectedLifeHours: 3000,
                initialThicknessMm: 100,
                currentThicknessMm: ima.rem,
                remainingConditionPercent: ima.rem,
                status: 'ATIVO',
              });
            }
            eqsCreated++;
          }
        }
        continue;
      }

      // Ensure at least 1 linked Equipment exists under the other TAGs
      const existingEqs = eqsByTagId.get(tagRow.id) ?? [];

      if (existingEqs.length === 0) {
        const bladeModel = isConveyorOrFeeder
          ? `LAM-PU-${widthMm ?? 1200}`
          : null;

        const [eqRow] = await db
          .insert(equipments)
          .values({
            clientId: client.id,
            unitId: unit.id,
            areaId,
            tagId: tagRow.id,
            manufacturer: 'IMA',
            model: isConveyorOrFeeder ? `Raspador ${item.tag}` : item.equipamento.slice(0, 60),
            equipmentType: isConveyorOrFeeder ? 'Raspador Primário' : item.equipamento,
            scraperType: isConveyorOrFeeder ? 'Lâmina Segmentada' : null,
            scraperPosition: isConveyorOrFeeder ? 'PRIMARIO' : 'OUTRO',
            beltWidthMm: widthMm,
            transportedMaterial: 'Minério de Ferro',
            bladeModel,
            bladeMaterial: isConveyorOrFeeder ? 'Poliuretano 90A' : null,
            bladeQuantity: isConveyorOrFeeder ? Math.max(2, Math.round((widthMm ?? 1200) / 300)) : 1,
            installedAt: new Date(),
            supplyMode: 'VENDA',
            operationalCondition: condition,
            currentRemainingPercent: isDeactivated ? 0 : 100,
            expectedBladeLifeHours: isConveyorOrFeeder ? 1200 : null,
            notes: `Cap. F40: ${item.f40Cap} | Pot: ${item.f40Pot} | Dim: ${bestDim} | Obs: ${item.f40Obs !== '-' ? item.f40Obs : item.f21Obs}`,
          })
          .returning();

        if (bladeModel) {
          await db.insert(components).values({
            equipmentId: eqRow.id,
            clientId: client.id,
            componentType: 'LAMINA',
            manufacturer: 'IMA',
            model: bladeModel,
            material: 'Poliuretano 90A',
            quantity: eqRow.bladeQuantity,
            cycleNumber: 1,
            installedAt: new Date(),
            expectedLifeHours: 1200,
            remainingConditionPercent: isDeactivated ? 0 : 100,
            status: isDeactivated ? 'DESATIVADO' : 'ATIVO',
          });
        }
        eqsCreated++;
      }
    }

    console.log(
      `[Import] Concluído! TAGs criadas: ${tagsCreated} | TAGs atualizadas: ${tagsUpdated} | Equipamentos criados: ${eqsCreated}.`
    );
  } finally {
    await ctx.close();
  }
}

run().catch((err) => {
  console.error('[Import] Erro:', err);
  process.exit(1);
});
