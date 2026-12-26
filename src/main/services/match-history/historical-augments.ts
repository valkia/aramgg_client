import type { SupportedDataLocale } from '../../../shared/ipc-contract.ts'
import type { HextechAramQueryLabels } from './hextech-aram-query-service.ts'

// Former ARAM: Mayhem picks from the May 2026 site snapshot and client 16.15.2,
// absent from 16.24.5. Names use the site's augments-names-i18n data by exact ARAM ID.
// Keep these display labels separate from the live pool used for collection progress.
type HistoricalAugment = readonly [icon: string, zhCN: string, zhTW: string, enUS: string, koKR: string, zhMY: string]
const nameIndex: Record<SupportedDataLocale, 1 | 2 | 3 | 4 | 5> = {
  'zh-CN': 1, 'zh-TW': 2, 'en-US': 3, 'ko-KR': 4, 'zh-MY': 5,
}

const historical: Readonly<Record<number, HistoricalAugment | undefined>> = {
  1009: ['buffbuddies_large.png', '霸符兄弟', '增益麻吉', 'Buff Buddies', '쌍버프', '增益伙伴'],
  1023: ['demonsdance_large.png', '魔鬼之舞', '不死魔舞', 'Demon\'s Dance', '악마의 춤', '恶魔之舞'],
  1032: ['spiritualpurification_large.png', '裁决使', '處刑者', 'Executioner', '처형자', '处刑者'],
  1035: ['feeltheburn_large.png', '感受燃烧', '燒起來吧', 'Feel the Burn', '저주의 화염', '热情爆燃'],
  1039: ['frostwraith_large.png', '冰霜 幽灵', '寒霜幽魂', 'Frost Wraith', '서리 망령', '寒霜幽魂'],
  1042: ['guiltypleasure_large.png', '恶趣味', '惡趣味', 'Guilty Pleasure', '죄책감의 쾌락', '罪恶快感'],
  1050: ['keystoneconjurer_large.png', '基石法师', '符文術士', 'Keystone Conjurer', '핵심 룬 요술사', '基石巫师'],
  1052: ['lightningstrikes_large.png', '闪电打击', '電光石火', 'Lightning Strikes', '벼락', '闪电打击'],
  1064: ['perseverance_large.png', '坚韧', '剛毅', 'Perseverance', '인내심', '坚韧'],
  1066: ['quantumcomputing_large.png', '量子计算', '量子計算', 'Quantum Computing', '양자 연산', '量子运算'],
  1069: ['repulsor_large.png', '退敌力场', '反重力裝置', 'Repulsor', '반발', '冲击波'],
  1070: ['restlessrestoration_large.png', '无休回复', '回復不休', 'Restless Restoration', '끊임없는 회복', '不休回复'],
  1075: ['slowcooker_large.png', '慢炖', '細煮慢燉', 'Slow Cooker', '찜솥', '细火慢炖'],
  1082: ['thebrutalizer_large.png', '残暴之力', '兇殘之柄', 'The Brutalizer', '야수화', '残暴之力'],
  1085: ['tormentor_large.png', '折磨者', '烈焰折磨', 'Tormentor', '고문자', '折磨大师'],
  1086: ['trueshotprodigy_large.png', '精准奇才', '彈幕神童', 'Trueshot Prodigy', '정조준 일격 신동', '狙击天才'],
  1107: ['twicethrice_large.png', '接二连三', '二次三次', 'Twice Thrice', '두 배 세 배', '三番两次'],
  1108: ['selfdestruct_large.png', '自我毁灭', '自我毀滅', 'Self Destruct', '자폭', '自毁'],
  1198: ['holyfire_large.png', '圣火', '神聖之火', 'Holy Fire', '신성한 불길', '神圣之火'],
  1220: ['fanthehammer_large.png', '连拨击锤', '旋風鎚', 'Fan The Hammer', '탄환 세례', '连发射击'],
  1250: ['slowandsteady_large.png', '一板一眼', '穩紮穩打', 'Slow And Steady', '천천히, 꾸준히', '稳扎稳打'],
  1313: ['cheating_large.png', '作弊：我能回城！', '作弊', 'Cheating', '부정 행위', '作弊'],
  1316: ['windbeneathblade_large.png', '刃下生风', '刃下狂風', 'Wind Beneath Blade', '칼날 아래 바람', '刃下疾风'],
  1317: ['upgradecutlass_large.png', '升级：弯刀', '升級彎刀', 'Upgrade Cutlass', '해적검 업그레이드', '升级 弯刀'],
  1321: ['darksteeltalons_large.png', '砍伤', '深割', 'Gash', '깊은 상처', '划伤'],
  1327: ['adamant_large.png', '坚若磐石', '意志堅定', 'Adamant', '단호함', '坚定不移'],
  1330: ['mobiuscoil_large.png', '活力再生', '活力補給', 'ReEnergize', '재충전', '活力补给'],
  1334: ['snowballupgrade_large.png', '升级：雪球', '雪球升級', 'Snowball Upgrade', '눈덩이 업그레이드', '雪球升级'],
  1338: ['upgradehubris_large.png', '升级：狂妄', '升級傲慢', 'Upgrade Hubris', '오만 업그레이드', '升级 傲慢'],
  1339: ['laseheal_large.png', '激光治疗', '雷射治療', 'Laser Heal', '체력 회복 광선', '激光治疗术'],
  1340: ['upgrademikaelsblessing_large.png', '升级：米凯尔的祝福', '升級米凱的祝福', 'Upgrade Mikael\'s Blessing', '미카엘의 축복 업그레이드', '升级 米凯的祝福'],
  1341: ['hatonahat_large.png', '帽上加帽', '帽上加帽', 'Hat on a Hat', '모자 겹쳐쓰기', '帽上加帽'],
  1342: ['snowballupgrade_large.png', '雪球扭蛋机', '雪球輪盤', 'Snowball Roulette', '눈덩이 룰렛', '雪球轮盘'],
  1343: ['sneakerhead_large.png', '王中王，靴中靴', '球鞋收藏家', 'Sneakerhead', '신발 수집가', '球鞋发烧友'],
  1345: ['spiritualpurification_large.png', '心灵净化', '靈魂淨化', 'Spiritual Purification', '영혼의 정화', '心灵净化'],
  1346: ['vampired_large.png', '吸血习性', '吸血迷信', 'Vampirism', '흡혈병', '吸血'],
  1356: ['criticalmissile_large.png', '暴击飞弹', '暴擊沖天炮', 'Critical Missile', '치명적 미사일', '暴击飞弹'],
  1372: ['babykitty_large.png', '小猫咪找妈妈', '我是小貓咪媽咪在哪裡', 'I\'m a Baby Kitty Where is Mama', '엄마 찾는 아기 고양이', '小猫咪找妈妈'],
  1391: ['redenvelopes_large.png', '红包', '紅包', 'Red Envelopes', '붉은 봉투', '红包'],
  1397: ['cerberus_large.png', '地狱三头犬', '地獄三頭犬', 'Cerberus', '케르베로스', '地狱三头犬'],
  1400: ['nightstalking_large.png', '最终都市列车', '終城快車', 'Final City Transit', '최후의 도시 대중교통', '终末之城交通'],
  1405: ['speeddemon_large.png', '速度恶魔', '極限衝鋒', 'Speed Demon', '질주하는 악마', '速度恶魔'],
  1406: ['grandmaschilioil_large.png', '祖母的辣椒油', '阿嬤的辣油', 'Grandma\'s Chili Oil', '할머니의 고추기름', '奶奶的辣椒油'],
  1409: ['poroblast_large.png', '魄罗爆破手', '普羅能量炮', 'Poro Blaster', '포로 발사기', '普罗冲击波'],
  1411: ['upgradecollector_large.png', '升级：荆棘之甲', '升級荊棘之甲', 'Upgrade Thornmail', '가시 갑옷 업그레이드', '升级 荊棘之甲'],
  1414: ['orbitallaser_large.png', '卡皮巴拉空投', '空降水豚', 'Droppybara', '카피바라 폭격', '水豚大空投'],
  1418: ['crackopenthategg_large.png', '砸开那颗蛋', '敲爆那顆蛋', 'Crack Open That Egg', '알 깨기', '敲开那颗蛋'],
  1424: ['missingping_large.png', '？？？', '？？？', '???', '???', '？？？'],
  2001: ['watchoutgrapefruit_large.png', '当心小蛋糕！', '小心杯子蛋糕！', 'Heads Up Cupcake!', '컵케이크 조심해!', '当心蛋糕！'],
  2002: ['voidrift_large.png', '虚空裂隙', '虛空裂縫', 'Void Rift', '공허 균열', '虚空裂缝'],
  2003: ['poroking_large.png', '魄罗之王的弹跳', '普羅王跳跳', 'Bounce of the Poro King', '포로 왕의 바운스', '普罗王大弹跳'],
  2006: ['dropkick_large.png', '飞身踢', '奪命飛踢', 'Dropkick', '드롭킥', '飞身踢'],
  2007: ['littledevil_large.png', '你肩上的恶魔', '小惡魔在低語', 'Devil on Your Shoulder', '어깨 위의 악마', '随身恶魔'],
  2008: ['weightedpopoffs_large.png', '负重爆气', '重磅爆發', 'Weighted Popoffs', '중량 폭주', '高能爆发'],
  2024: ['critncast_large.png', '由暴生急', '暴擊和施法', 'Crit \'n Cast', '치명적 가속', '暴击施法'],
  2031: ['drop_bear_small.png', '空投熊', '天降戰熊', 'DropBear', '곰 투하', '空降熊'],
  2034: ['sharktempest_large.png', '鲨鱼暴风', '鯊魚風暴', 'Shark Tempest', '상어 폭풍', '鲨鱼风暴'],
  2042: ['brushpower_large.png', '藏身草丛', '躲草叢', 'Hide on Bush', 'Hide on bush', '草丛埋伏'],
  2046: ['questporocharge_large.png', '魄罗蛮冲', '普羅衝鋒', 'Poro Stampede', '포로 쇄도', '普罗奔袭'],
  2063: ['whenthedarknesscomes_large.png', '位面转移', '次元轉移', 'Dimension Shift', '차원 이동', '次元跃迁'],
  2080: ['snowbomb_large.png', '冰雪爆裂', '雪爆', 'Snowblast', '눈 폭발', '冰雪轰爆'],
  2082: ['equillibrium_large.png', '我们的治疗', '共享治療', 'Our Healing', '우리의 치유', '集体治疗'],
  2089: ['youchmycoins_large.png', '哎哟，我的硬币！', '哎呀，我的金幣！', 'Yowch, My Coins!', '으악, 내 동전!', '哎呀，我的钱！'],
  2095: ['highroller_large.png', '掷骰狂人', '豪氣賭客', 'High Roller', '도박꾼', '豪掷千金'],
  2118: ['skipthebasic_large.png', '大招工具人', '大絕電腦', 'Ult Bot', '궁극기 봇', '终极机器人'],
  2128: ['bloodmoney2_large.png', '炽燃利息', '燃燒利息', 'Combusting Interest', '타오르는 이자', '引燃热情'],
  2137: ['patontheback_large.png', '轻拍背部', '拍拍鼓勵', 'Pat On The Back', '격려하기', '拍拍肩膀'],
}

export function matchAugment(labels: HextechAramQueryLabels, id: number) {
  const active = labels.augments?.get(id)
  if (active?.name && active.iconUrl) return active
  const previous = historical[id]
  if (!previous || !labels.locale) return active
  return {
    ...active,
    name: active?.name || previous[nameIndex[labels.locale]],
    iconUrl: active?.iconUrl || 'https://cdn.dtodo.cn/hextech/augment-icons/' + previous[0],
  }
}
