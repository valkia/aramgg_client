import type { SupportedDataLocale } from '../../shared/ipc-contract.ts'

// Game audio for patch 16.24. See docs/YEAR_IN_REVIEW_COPY_ZH_CN.md for sources.
// zh-TW and zh-MY use the default English voice pack in champion select.
const voiceIndex: Record<SupportedDataLocale, 0 | 1 | 2> = {
  'zh-CN': 0, 'en-US': 1, 'zh-TW': 1, 'zh-MY': 1, 'ko-KR': 2,
}

type VoiceLines = readonly [zhCN: string, english: string, koKR: string]

// Jinx uses her in-game attack line. Bard and Rek’Sai have no spoken line.
const lines: Readonly<Record<number, VoiceLines | undefined>> = {
  1: ['火焰是我最喜欢的玩具！', 'You wanna play too? It’ll be fun!', '너도 같이 놀래? 재밌겠다!'], // Annie
  2: ['所到之处，寸草不生！', 'Leave nothing behind!', '아무것도 남기지 않겠다!'], // Olaf
  3: ['是时候重拳出击了！', 'Time to make an impact!', '힘을 발휘할 시간이군!'], // Galio
  4: ['胜利女神在微笑。', 'Lady Luck is smilin’.', '행운의 여신이 내게 미소를 짓는군.'], // TwistedFate
  5: ['长枪一杆，历战万千！', 'One spear, one thousand battles.', '창 한 자루로 천 번의 전투를 치렀지!'], // XinZhao
  6: ['不破不立。', 'You cannot know strength… until you are broken.', '부러져 봐야… 얼마나 강한지 알 수 있지.'], // Urgot
  7: ['黑玫瑰将再次绽放。', 'The Black Rose shall bloom once more.', '검은 장미단은 다시 피어날 겁니다.'], // Leblanc
  8: ['血流成河。', 'The rivers will run red.', '강이 핏빛으로 물들 것이다.'], // Vladimir
  9: ['恐惧！', 'Fear…', '공포…'], // Fiddlesticks
  10: ['我的完美，必会令人颤栗！', 'They shall tremble at my perfection.', '모두가 내 전능함을 경외하리라.'], // Kayle
  11: ['我的剑，就是你的剑。', 'My blade is yours.', '나의 검은 당신의 것이오.'], // MasterYi
  12: ['没什么可以把俺击退！', 'Nothing can hold me back!', '누구도 날 막지 못해!'], // Alistar
  13: ['灾难始终慢我一步。', 'A step ahead of cataclysm.', '대재앙에 한발 앞서가는 거다!'], // Ryze
  14: ['休息是属于活物们的。', 'Rest is for the living.', '휴식은… 산 자를 위한… 것이다!'], // Sion
  15: ['我总能拿到买路钱，要么拿钱，要么拿命。', 'I always take my toll—blood or gold.', '내 건 내가 알아서 챙겨. 목숨이든, 돈이든.'], // Sivir
  16: ['只要我还活着，就不会有人遭受苦难。', 'Let me guide you.', '내 숨이 붙어 있는 한 고통받게 두진 않아요.'], // Soraka
  17: ['班德尔斥候提莫，前来报到！', 'Bandle scout Teemo reporting for duty!', '밴들 정찰대원 티모, 보고드립니다!'], // Teemo
  18: ['一日为班德尔炮手，终身为班德尔炮手！', 'Once a Bandle gunner, always a Bandle gunner!', '일단 한 번 쏘고 나면 또 쏘고 싶을 거예요!'], // Tristana
  19: ['血在流，一个不留。', 'Blood runs… they all run.', '피비린내다! 도망쳐라…'], // Warwick
  20: ['和好朋友一起冒险才好玩！', 'Every adventure is better with a friend!', '모험은 역시 친구랑 같이 해야 신나는 법!'], // Nunu
  21: ['好运不会眷顾傻瓜。', 'Fortune doesn’t favor fools.', '행운은 멍청이를 싫어하는 법이지.'], // MissFortune
  22: ['世间万物，皆系于一箭之上。', 'All the world on one arrow.', '화살 한 발로 세상을 평정해 주지.'], // Ashe
  23: ['我的大刀早已饥渴难耐了！', 'This’ll be a slaughter.', '손쉬운 사냥이 되겠군!'], // Tryndamere
  24: ['开打开打！', 'Let’s do this.', '자, 한번 해 보자고!'], // Jax
  25: ['被束缚的我，却不会屈服。', 'I am bound, but I will not break.', '날개를 묶었다고 의지까지 꺾인 건 아니야.'], // Morgana
  26: ['就知道你会选我。', 'I knew you would do that…', '그리할 줄 알고 있었소.'], // Zilean
  27: ['要来一杯吗？', 'How about a drink?', '한잔하겠나?'], // Singed
  28: ['承认吧，你就是想我。', 'You know you want me.', '날 원하잖아, 그렇지?'], // Evelynn
  29: ['你想要什么？', 'What doesn’t kill you just isn’t finished yet.', '죽거나 죽이거나. 약육강식은 그런 거지!'], // Twitch
  30: ['极悲，极乐，平和，每个必经阶段都有其美妙之处。', 'Agony, ecstasy, peace. Every passing has a beauty all its own.', '고통, 희열, 그리고 평화. 죽음은 언제나 아름답다.'], // Karthus
  31: ['你想让你所知的世界毁灭，是吗？', 'You’d wish the world you know to end! Yes…', '세계의 종말을 원한다고? 좋아…'], // Chogath
  32: ['我还以为你从来都不会选我呢。', 'I thought you’d never pick me.', '날 선택해 줄 줄은 정말 몰랐어.'], // Amumu
  33: ['一起找点乐子吧。', 'OK.', '그래.'], // Rammus
  34: ['冰凤展翅！', 'On my wings.', '내 날개를 타고.'], // Anivia
  35: ['来次魔术戏法，怎么样？', 'How about a magic trick?', '마술 하나 보여줄까?'], // Shaco
  36: ['医生来查房啦！', 'The doctor is… uh… in!', '아, 문도 박사… 납신다!'], // DrMundo
  37: ['今天我们演奏哪首曲子？', 'What masterpiece shall we play today?', '오늘은 어떤 명작을 연주해 볼까요?'], // Sona
  38: ['必须维持力量的均衡。', 'The balance of power must be preserved.', '힘의 균형은 유지되어야 한다.'], // Kassadin
  39: ['为初生之土而战！', 'Fight for the First Lands!', '최초의 땅, 아이오니아를 위하여!'], // Irelia
  40: ['风之化身，听候您的差遣。', 'The tempest is at your command.', '바람의 힘을 마음껏 부리세요.'], // Janna
  41: ['不管是烈火还是深海，都取不走我的命！', 'Neither the flames nor the depths could claim me.', '지옥의 불길도, 죽음의 심연도 이 몸을 넘볼 순 없다.'], // Gangplank
  42: ['王牌飞行员申请出战！', 'I’m up to snuff, and gots me an ace machine!', '상황 파악 끝! 최고의 전투기까지 있다구!'], // Corki
  43: ['要永远相信你的灵魂。', 'Always trust your spirit.', '항상 정신을 집중하세요.'], // Karma
  44: ['我曾踏足山巅，也曾进入低谷，二者都让我受益良多。', 'That glimmer of hope you see, that’s me.', '희망의 빛이 보이십니까? 그게 바로 접니다.'], // Taric
  45: ['如果我俩角色互换，我会让你看看什么叫残忍！', 'Know that if the tables were turned, I would show you no mercy!', '내가 너였다면 너에게 어떤 자비도 없었을 거란 것만 알아둬.'], // Veigar
  48: ['巨魔时间到了！', 'Time to troll!', '트롤 한 판 해볼까?'], // Trundle
  50: ['畏惧看不见的力量吧！', 'Fear the power you do not see.', '네가 못 보는 힘, 그것이 진짜 공포다.'], // Swain
  51: ['随时准备破案。', 'I’m on the case.', '이 사건은 내가 맡죠.'], // Caitlyn
  53: ['发动机已启动，随时可以出发。', 'Fired up and ready to serve.', '시스템 가동. 준비 완료.'], // Blitzcrank
  54: ['坚如磐石。', 'Rock solid.', '바위처럼 단단하게!'], // Malphite
  55: ['我已经做出了我的选择。', 'Violence solves everything.', '폭력은 모든 것을 해결해 주지.'], // Katarina
  56: ['拥抱黑暗吧！', 'Embrace the darkness.', '어둠을 맞이하라!'], // Nocturne
  57: ['群岛将再次茂盛。', 'The Isles will bloom again!', '군도의 빛을 되찾으리라!'], // Maokai
  58: ['所有人都得死！', 'As I live, all will die!', '내가 살아 있는 한 모두 죽는다!'], // Renekton
  59: ['犯我德邦者，虽远必诛！', 'By my will, this shall be finished.', '내 의지로 여기서 끝을 보겠노라.'], // JarvanIV
  60: ['蛛网之内，只有蜘蛛才能安然无恙。', 'Only the spider is safe in her web.', '거미줄에선 거미만 안전하지.'], // Elise
  61: ['我们会帮你杀敌，这肯定很有趣。', 'We will kill your enemies. That will be fun.', '당신의 적을 죽이겠어요. 재미있겠네요.'], // Orianna
  62: ['俺老孙来也！', 'I will be the best.', '내가 최고가 되겠어!'], // MonkeyKing
  63: ['准备好进入火焰世界了吗？', 'Ready to set the world on fire?', '세상을 불태울 준비는 되었나?'], // Brand
  64: ['我用双手成就你的梦想。', 'Your will, my hands.', '당신의 뜻대로 싸우겠소.'], // LeeSin
  67: ['让我们来猎杀那些陷入黑暗中的人吧！', 'Let us hunt those who have fallen to darkness.', '어둠에 빠진 자들을 사냥해 볼까?'], // Vayne
  68: ['我们战斗吧！', 'Let’s get in the fight!', '자, 한번 붙어 보자고!'], // Rumble
  69: ['我的毒没有解药。', 'There is no antidote for me.', '날 막을 해독제는 없을걸?'], // Cassiopeia
  72: ['我是守护以绪塔尔的先锋。', 'I am the vanguard of Ixtal’s protection.', '내가 바로 이쉬탈을 수호하는 선봉장이다.'], // Skarner
  74: ['确实是个明智的选择。', 'Indeed, a wise choice.', '정말 현명한 선택이에요!'], // Heimerdinger
  75: ['生与死，轮回不止。我们生，他们死。', 'The cycle of life and death continues. We will live, they will die.', '삶과 죽음의 순환은 계속된다. 우리는 살 것이고, 저들은 죽을 것이다.'], // Nasus
  76: ['我听到丛林的召唤。', 'The wild calls. I answer.', '야생이 부르면 내가 응답한다.'], // Nidalee
  77: ['纷争哺育了弗雷尔卓德。', 'Conflict feeds the Freljord.', '갈등은 프렐요드의 원동력이지.'], // Udyr
  78: ['我不是英雄，只是个拿锤子的约德尔人。', 'I’m no hero—just a Yordle with a hammer.', '영웅이라뇨, 전 그저 망치를 든 요들일 뿐이에요!'], // Poppy
  79: ['你买单，我就来！', 'If you’re buying, I’m in!', '네가 사는 거라면 나도 끼지.'], // Gragas
  80: ['于战火中，我们得以重生。', 'In battle, we are reborn.', '전쟁에서 우린 다시 태어난다!'], // Pantheon
  81: ['任务已接受！等等，我们要去哪儿？', 'Quest accepted! …Wait, where are we going?', '임무를 수락하지. 잠깐, 어디 가는 거라고?'], // Ezreal
  82: ['天命，主宰，欺诈。', 'Destiny. Domination. Deceit.', '운명, 지배, 그리고 기만.'], // Mordekaiser
  83: ['别怕，我会让你的尸体派上大用场的。', 'Fear not… I will make use of your corpse.', '두려워 마라. 네 시체는 잘 써주마.'], // Yorick
  84: ['不听命于任何人的刺客最可怕。', 'Fear the assassin with no master.', '경외하라. 나는 섬기는 이 없는 암살자다.'], // Akali
  85: ['均衡存乎万物之间。', 'The eyes never lie.', '눈은 절대 거짓말을 하지 않지.'], // Kennen
  86: ['人在塔在！', 'My heart and sword always for Demacia.', '내 검과 심장은 데마시아의 것이다!'], // Garen
  89: ['黎明就在眼前。', 'The dawn has arrived.', '새벽이 밝았습니다!'], // Leona
  90: ['等待湮灭！', 'Oblivion awaits!', '종말이 기다린다!'], // Malzahar
  91: ['刀下生，刀下死。', 'Live and die by the blade.', '칼에 살고 칼에 죽는다.'], // Talon
  92: ['断剑重铸之日，骑士归来之时！', 'What is broken can be reforged.', '부러진 건 다시 붙이면 돼.'], // Riven
  96: ['用餐时间到了！', 'Time to feast!', '만찬의 시간이다.'], // KogMaw
  98: ['您果然深思熟虑。', 'A demonstration of superior judgment.', '훌륭한 판단의 표본이로군.'], // Shen
  99: ['都亮起来吧！', 'Let’s light it up!', '어디 한번 길을 밝혀 보죠!'], // Lux
  101: ['我来让你见识一下真正的魔法吧，召唤师！', 'I will be free.', '난… 해방될 것이다!'], // Xerath
  102: ['怒火在翻腾。', 'My fury rises.', '내 분노가 용솟음친다.'], // Shyvana
  103: ['聪明的狐狸永远不会上套。', 'A clever fox is never caught.', '똑똑한 여우는 절대 잡히지 않거든.'], // Ahri
  104: ['我与死亡同行。', 'Dead man walkin’.', '내가 돌아왔다.'], // Graves
  105: ['要我吃掉他们？', 'Let me at ’em!', '내가 혼내줄게!'], // Fizz
  106: ['感受来自莽荒的力量吧！', 'Feel the power of the wild.', '야생의 힘이다!'], // Volibear
  107: ['今晚，猎个痛快！', 'Tonight, we hunt!', '오늘 밤 사냥을 나선다.'], // Rengar
  110: ['罪人必受苦痛。', 'The guilty will know agony.', '죄지은 자, 고통받을지어다.'], // Varus
  111: ['大海无量。', 'Beware the depths.', '물이 깊으니… 조심해.'], // Nautilus
  112: ['加入光荣的进化吧！', 'Join the glorious evolution.', '영광스러운 진화에 동참하라!'], // Viktor
  113: ['值得我信赖的只有力量。', 'Trust nothing but your strength.', '네가 가진 힘, 믿을 건 오직 그뿐이야!'], // Sejuani
  114: ['我渴望有价值的对手。', 'I long for a worthy opponent.', '겨뤄볼 만한 상대 어디 없나?'], // Fiora
  115: ['来，炸个痛快！', 'This’ll be a blast!', '빵야!'], // Ziggs
  117: ['见到你很高兴！', 'Pleased to meet you!', '만나서 반갑습니다!'], // Lulu
  119: ['欢迎来到德莱联盟！', 'Welcome to the League of Draven.', '드레이븐의 리그에 오신 걸 환영한다.'], // Draven
  120: ['见识下暗影岛之力吧！', 'Behold, the might of the Shadow Isles.', '그림자 군도의 위력을 똑똑히 봐라!'], // Hecarim
  121: ['改变就是好事。', 'Change… is good.', '변화란 좋은 거야.'], // Khazix
  122: ['只有我才能带领我们走向胜利！', 'They will regret opposing me.', '오직 나만이 승리로 이끌 수 있다.'], // Darius
  126: ['为了更美好的明天而战！', 'I fight for a brighter tomorrow.', '나는 더 나은 미래를 위해 싸운다.'], // Jayce
  127: ['所有人都将臣服，只是时机未到。', 'I will bury the world in ice.', '이 세상을 꽁꽁 얼려주지.'], // Lissandra
  131: ['一轮新月正在冉冉升起。', 'A new moon is rising.', '새로운 달이 떠오르고 있다.'], // Diana
  133: ['正义展翅翱翔！', 'Justice takes wing.', '정의의 날개로!'], // Quinn
  134: ['我的能量，无穷无尽！', 'So much untapped power!', '내 안엔 무한한 힘이 넘친다!'], // Syndra
  136: ['自然如此。', 'Naturally.', '당연하지.'], // AurelionSol
  141: ['你够资格吗？也许不够。', 'Will you prove worthy? Probably not.', '네 능력을 입증해 볼 테냐? 내가 왜?'], // Kayn
  142: ['好呀，这才好玩嘛，对不对？', 'Yes! This’ll be fun! Right?', '야호! 재밌겠다, 그치?'], // Zoe
  143: ['感受荆棘的拥抱吧！', 'Feel the thorns’ embrace.', '가시덤불에 포근히 안겨 봐.'], // Zyra
  145: ['你是猎人，还是猎物？', 'Are you the hunter… or the prey?', '사냥꾼이냐, 사냥감이냐.'], // Kaisa
  147: ['你我一起，改变世界。', 'Let’s change the world!', '세상을 바꿔보는 거야.'], // Seraphine
  150: ['Gnar gada!', 'Gnar gada!', '나르 가다!'], // Gnar
  154: ['我为了战斗而生！', 'I was made for this… literally.', '딱 봐도 잘 싸우게 생기지 않았어?'], // Zac
  157: ['死亡如风，常伴吾身。', 'Death is like the wind—always by my side.', '죽음은 바람과 같지. 늘 내 곁에 있으니.'], // Yasuo
  161: ['知识来源于分解。', 'Knowledge through… disintegration.', '해체하여 지식을 습득한다.'], // Velkoz
  163: ['命数如织，当为磐石。', 'Know the loom. Be the stone.', '마법의 베틀로 바위를 엮어내리라.'], // Taliyah
  164: ['精准与否，就是屠宰和手术的区别。', 'Precision is the difference between a butcher and a surgeon.', '정교함이 없다면 망나니일 뿐.'], // Camille
  166: ['解决一个败类，世界就正常一分。', 'Fixing the world, one scoundrel at a time!', '한 번에 한 놈씩 세상을 바로잡아 주지.'], // Akshan
  200: ['我是轰鸣的寂静。', 'I am the voice of the silence.', '내가 바로 적막의 목소리다.'], // Belveth
  201: ['心脏是最强壮的肌肉。', 'The heart is the strongest muscle.', '가장 듬직한 심장이 되어드리지.'], // Braum
  202: ['我于杀戮之中盛放，亦如黎明中的花朵。', 'In carnage, I bloom, like a flower in the dawn.', '학살의 현장에서 난 피어오른다. 붉은 여명에 피어나는 꽃처럼.'], // Jhin
  203: ['执子之魂，与子共生。', 'Never one… without the other.', '함께가 아니면 아무것도 아니다.'], // Kindred
  221: ['我只要一点火花就行。', 'A spark is all I need!', '짜릿함 하나면 충분해.'], // Zeri
  222: ['笑一下，我们在玩射击游戏呢！', 'Smile! It’s called gun play.', '웃어봐, 총 가지고 장난하는 거야!'], // Jinx
  223: ['叫我国王，叫我恶魔，河水会遗忘那些已被淹没的名字。', 'Call me king, call me demon. Water forgets the names of the drowned.', '왕이든 폭군이든 마음대로 불러라. 강물은 망자의 이름까지 기억해 주진 않으니까.'], // TahmKench
  233: ['你好，你好啊！我饿坏了。哦对，我叫贝蕾亚。', 'Nice to meet you! I’m hungry. I mean… Briar!', '반가워, 난 배고파! 아니, 브라이어야.'], // Briar
  234: ['永失吾爱，举目破败。', 'Love ruins all.', '사랑 뒤엔 몰락뿐.'], // Viego
  235: ['在黑雾里，没有谁孤军奋战。', 'No one fights alone in the Mist.', '검은 안개를 홀로 상대하지 마.'], // Senna
  236: ['人终有一死，而有些人则需要一点小小的帮助。', 'Everybody dies. Some just need a little help.', '결국 모두 죽기 마련. 내가 좀 거들어주지.'], // Lucian
  238: ['无形之刃，最为致命。', 'The unseen blade is the deadliest.', '보이지 않는 검이 가장 무서운 법.'], // Zed
  240: ['我发现勇气根本靠不住，只有完全的疯狂才有意义。', 'I find courage unpredictable. It’s total insanity you can rely on!', '용기? 그런 게 왜 필요해? 광기! 그래, 그게 진짜지.'], // Kled
  245: ['时间不在于你拥有多少，而在于你怎样使用。', 'It’s not how much time you have, it’s how you use it.', '시간이 얼마나 있는진 상관없어. 어떻게 쓰느냐가 중요하지.'], // Ekko
  246: ['我理应受到你的仰慕。', 'You may now appreciate me.', '너도 내 진가를 알게 되겠군.'], // Qiyana
  254: ['先打一拳！打的时候再把问题问遍！', 'Punch first. Ask questions while punching.', '일단 한 대 맞아. 질문은 나중에 하고.'], // Vi
  266: ['聆听，灭绝的死寂吧！', 'Now, hear the silence of annihilation!', '고요한 종말에 귀가 멀게 해 주마.'], // Aatrox
  267: ['我的命运由我做主！', 'I decide what the tide will bring.', '파도가 뭘 싣고 올진 나한테 달렸죠.'], // Nami
  268: ['恕瑞玛，你的皇帝回来了！', 'Shurima! Your emperor has returned!', '슈리마여, 너의 황제가 돌아왔다!'], // Azir
  350: ['有我有你，一鼓作气！', 'You and me, we got this!', '너랑 유미랑! 우리 함께 잘해 보자고!'], // Yuumi
  360: ['想要有个性，你算找对人了。', 'You want style? You’ve found her.', '스타일을 찾는 거야? 여깄잖아.'], // Samira
  412: ['我们要怎样进行这令人愉悦的折磨呢？', 'What delightful agony we shall inflict.', '어떤 고통을 선사해 줄까?'], // Thresh
  420: ['说教无益，折断的骨头是更好的课本。', 'I’m not big on sermons—broken bones teach better lessons.', '설교는 필요 없다. 부러진 뼈가 더 큰 교훈을 새겨줄 테니.'], // Illaoi
  427: ['我最爱的颜色就是春色。', 'My favorite color is spring.', '내가 좋아하는 색은 봄, 봄빛이지.'], // Ivern
  429: ['所有背叛者都得死！', 'Death to all betrayers.', '배신자에겐 죽음뿐!'], // Kalista
  497: ['来支舞吧！', 'Let’s dance.', '한번 신나게 춰볼까?'], // Rakan
  498: ['我怎能拒绝共舞一曲的邀请呢？', 'I can never resist an invitation to dance.', '댄스 파티에 내가 빠질 순 없지!'], // Xayah
  516: ['好吧，我们走。', 'Fine, we go.', '알았네. 간다고, 가!'], // Ornn
  517: ['永别了，牢笼！', 'No more cages!', '해방이다!'], // Sylas
  518: ['选妮蔻就对了！', 'Neeko is best decision!', '니코, 정말 멋진 선택이야!'], // Neeko
  523: ['厄斐琉斯，千万利器，莫过于你的信念。', 'So many weapons, Aphelios. The deadliest is your faith.', '아펠리오스, 가장 강력한 무기는 바로 네 신념이야.'], // Aphelios
  526: ['滴水不漏，寸草不生。', 'Nothing gets in, no one gets out.', '아무도 받아들이지 않겠어. 누구도 빠져나갈 수 없을 테니까.'], // Rell
  555: ['把他们全拖下水。', 'Sink ’em all.', '모두… 빠뜨려 주마!'], // Pyke
  711: ['行，随你的便。', '’Kay. See if I care.', '뭐, 그러든가 말든가.'], // Vex
  777: ['一剑诛恶，一剑镇魂。', 'One to cut, one to seal.', '하나로 베고, 다른 하나로 봉인하리.'], // Yone
  799: ['恶狼不讲仁慈。', 'A wolf has no mercy.', '늑대에게 자비란 없다.'], // Ambessa
  800: ['打破一切界定。', 'Shatter their expectations.', '저들의 예상은 빗나갈 겁니다.'], // Mel
  804: ['今，当修剪节外之木。', 'The time has come to prune the tree.', '가지치기할 시간이군.'], // Yunara
  805: ['你有心病？我有解药。', 'Guilt’s a sickness, and I’ve got the cure.', '죄책감은 병이야. 내가 고쳐주지.'], // Locke
  875: ['那必须是我了。', 'I’m undisputed.', '난 최강이다!'], // Sett
  876: ['是我吗？梦成真了！', 'Me? A dream come true.', '정말? 날? 꿈이 이루어졌어!'], // Lillia
  887: ['抬起头，仰起脸。剪刀也拿好了。', 'Head high, chin up, scissors ready!', '자신 있게! 어깨 펴고, 가위 들고!'], // Gwen
  888: ['如果你惜命，就该叫我戈拉斯克夫人。', 'It’s ‘Miss Glasc’… if you value your life.', '살고 싶으면 글라스크 님이라고 불러라.'], // Renata
  893: ['面纱之外，亦有世界。', 'See with eyes unclouded.', '있는 그대로를 보는 거야.'], // Aurora
  895: ['快乐，永不褪色。', 'Joy, unceasing and forever!', '기쁨이 영원토록 함께하리라!'], // Nilah
  897: ['不想担惊受怕？那就去战斗！', 'Better to fight, than to live in fear.', '두려움 속에 사느니 맞서 싸우는 걸 택하리라.'], // KSante
  901: ['我是一团烈火！', 'I bring the heat!', '뜨겁게 달궈주지!'], // Smolder
  902: ['跟紧我，你就不冷啦！', 'Stick with me! I’ll keep you warm.', '내 옆에만 있어. 따뜻하게 해 줄게.'], // Milio
  904: ['堕落乃永恒之敌。', 'Fight against the fall.', '타락에 맞서 싸우리라.'], // Zaahen
  910: ['凝神对视，才有点睛之笔。', 'A painter meets their subject eye to eye.', '화가는 대상과 혼연일체를 이루는 법.'], // Hwei
  950: ['我们追猎不休。', 'We give chase!', '추적, 시작이다!'], // Naafiri
}

export function championVoiceLine(championId: number, locale: SupportedDataLocale): string | undefined {
  return lines[championId]?.[voiceIndex[locale]]
}
