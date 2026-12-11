/* UI strings: en / ru / zh (Traditional, Hong Kong) */
(function () {
  const S = {
    en: {
      layer_mem: '💭 Memories', mem_kicker: '💭 Artem was here', k_joke: 'Fun', all_stages: 'All stages', up_next: 'Coming up for Artem', passing: '📍 Artem is passing {place}', new_stories: '{n} new stories unlocked, tap to read', bell_inpage: 'Alerts show on this page', bell_on: '🔔 Alerts on: you will see when Artem passes a place', meet_title: 'Meet Artem', meet_text: 'One guy, one island, one very long day. Follow the dot, read the stories, send him energy!', discover: 'Discover the island', random: '🎲 Surprise me', all: 'All', k_legend: 'Legends', k_history: 'History', k_stat: 'Numbers', k_nature: 'Nature', k_food: 'Food', k_tip: 'Tips', k_personal: 'Artem', k_ai: 'AI', k_guide: 'Guides', guides: 'Local guides & reading', layer_stories: 'Stories', stories_none: 'More stories unlock as Artem walks.', ai_badge: '✨ AI', curated_badge: 'HK Around', personal_badge: 'from Artem',
      title: 'Hong Kong Island in One Day', sub: 'One Island. One Day. One Challenge.', date: '12 Dec 2026',
      st_ready: 'Ready', st_in_progress: 'On the trail', st_resting: 'Resting', st_completed: 'Completed', st_ended_early: 'Ended early',
      delayed: 'Live · {n}-min delay', paused: 'Live sharing paused',
      whole_route: 'Whole island', latest: 'Where is Artem?', layer_map: 'Map', layer_terrain: 'Terrain',
      start_in: 'Start in', planned_start: 'Start 04:00 HKT · Pok Fu Lam · counter-clockwise', starting_soon: 'Starting soon',
      route_progress: 'Island loop', remaining: 'to go', progress_note: 'Confirmed progress along the original trail.', skipped_note: '{km} skipped — not counted.', off_route: 'Away from the trail line right now — progress paused.',
      dist: 'Walked', dist_h: 'recorded GPS', plan: 'Loop', plan_h: 'full island', elapsed: 'Time', not_started: 'not started', started: 'started {t}',
      moving: 'Moving', moving_h: 'from GPS', speed: 'Speed', speed_h: 'moving avg', overall: '{v} overall', finish: 'Finish', estimated: 'Estimated', need_data: 'Estimated · need more data', finished: 'finished', ended: 'ended',
      elev: 'Climb', elev_route: 'of ~{v} m', elev_plan: 'planned · from GPX', na: 'no reliable data', last: 'Last update', no_data: 'no data yet',
      current_stage: 'Now', next_cp: 'Next', to_go: '{km} to go', target: 'target {t}',
      stages: 'Stages', target_times: 'target times HKT', now: 'now', skipped: 'skipped',
      journal: 'Expedition journal', no_entries: 'Journal entries will appear here during the expedition.', no_entries_live: 'No entries yet. Updates appear with a {n}-minute delay.', show_on_map: 'Show on map', open_link: 'Open video / link ↗',
      share: 'Share', share_copied: 'Link copied ✓', view_route: 'See the route',
      cheer_title: 'Cheer for Artem', cheer_sub: 'Tap to send energy — he sees every one.', msg_title: 'Messages to Artem', msg_name: 'Your name', msg_text: 'Write something encouraging…', msg_send: 'Send', msg_sent: 'Sent! Artem will see it 💚', msg_pending: 'Sent! It will appear after a quick check.', msg_closed: 'Messages are closed right now.', msg_empty: 'Be the first to send a message!', reply: 'Artem',
      places: 'Places on the trail', km_mark: 'km {km}', passed: 'passed ✓', ahead: 'ahead', known_for: 'Known for', fun_fact: 'Fun fact', ai_more: '✨ Tell me more', ai_note: 'AI-generated — may contain mistakes', ai_fail: 'AI is resting right now. Try later!', loading: 'Loading…',
      fresh_pos: 'Position as of {t} HKT · {n}-min privacy delay', fresh_none: 'No location shared yet. Positions appear with a {n}-minute delay.', fresh_zone: 'Near start/finish — exact position hidden for privacy.', fresh_stale: 'No new GPS data for {d}. Signal may be lost — the tracker will catch up.', fresh_paused: 'Live sharing is paused by Artem.', conn: 'Connection problem — retrying…',
      report: 'Expedition report', walked_in: 'walked in {d}', of_route: '{p}% of the original route',
      foot1: 'Personal challenge by Artem — not an official event. Live position is delayed and hidden near the start/finish for privacy.', powered: 'HK Around',
      sf: 'Start / Finish — Pok Fu Lam', you_here: 'Artem · {t} HKT',
    },
    ru: {
      layer_mem: '💭 Воспоминания', mem_kicker: '💭 Артём здесь был', k_joke: 'Шутки', all_stages: 'Все этапы', up_next: 'Скоро на пути Артёма', passing: '📍 Артём проходит {place}', new_stories: 'Открылось новых историй: {n}, нажми, чтобы прочитать', bell_inpage: 'Оповещения показываются на странице', bell_on: '🔔 Оповещения включены: увидишь, когда Артём проходит место', meet_title: 'Это Артём', meet_text: 'Один человек, один остров, один очень длинный день. Следи за точкой, читай истории, отправляй энергию!', discover: 'Открой остров', random: '🎲 Удиви меня', all: 'Все', k_legend: 'Легенды', k_history: 'История', k_stat: 'Цифры', k_nature: 'Природа', k_food: 'Еда', k_tip: 'Советы', k_personal: 'Артём', k_ai: 'ИИ', k_guide: 'Гиды', guides: 'Местные гиды и чтение', layer_stories: 'Истории', stories_none: 'Новые истории открываются по мере пути.', ai_badge: '✨ ИИ', curated_badge: 'HK Around', personal_badge: 'от Артёма',
      title: 'Остров Гонконг за один день', sub: 'Один остров. Один день. Один вызов.', date: '12 дек 2026',
      st_ready: 'Готов', st_in_progress: 'В пути', st_resting: 'Отдых', st_completed: 'Финиш!', st_ended_early: 'Завершено досрочно',
      delayed: 'Онлайн · задержка {n} мин', paused: 'Трансляция на паузе',
      whole_route: 'Весь остров', latest: 'Где Артём?', layer_map: 'Карта', layer_terrain: 'Рельеф',
      start_in: 'До старта', planned_start: 'Старт 04:00 HKT · Пок Фу Лам · против часовой', starting_soon: 'Скоро старт',
      route_progress: 'Круг вокруг острова', remaining: 'осталось', progress_note: 'Подтверждённый прогресс по маршруту.', skipped_note: '{km} пропущено — не засчитано.', off_route: 'Сейчас в стороне от маршрута — прогресс на паузе.',
      dist: 'Пройдено', dist_h: 'по GPS', plan: 'Круг', plan_h: 'весь остров', elapsed: 'Время', not_started: 'не начато', started: 'старт {t}',
      moving: 'В движении', moving_h: 'по GPS', speed: 'Скорость', speed_h: 'в движении', overall: '{v} в среднем', finish: 'Финиш', estimated: 'Прогноз', need_data: 'Прогноз · мало данных', finished: 'финиш', ended: 'завершено',
      elev: 'Набор', elev_route: 'из ~{v} м', elev_plan: 'план · по GPX', na: 'нет данных', last: 'Обновление', no_data: 'пока нет данных',
      current_stage: 'Сейчас', next_cp: 'Дальше', to_go: 'ещё {km}', target: 'план {t}',
      stages: 'Этапы', target_times: 'плановое время HKT', now: 'сейчас', skipped: 'пропущен',
      journal: 'Журнал экспедиции', no_entries: 'Здесь появятся записи во время экспедиции.', no_entries_live: 'Пока нет записей. Обновления — с задержкой {n} мин.', show_on_map: 'На карте', open_link: 'Видео / ссылка ↗',
      share: 'Поделиться', share_copied: 'Ссылка скопирована ✓', view_route: 'Весь маршрут',
      cheer_title: 'Поддержи Артёма', cheer_sub: 'Жми — он видит каждую реакцию.', msg_title: 'Сообщения Артёму', msg_name: 'Имя', msg_text: 'Напиши что-нибудь ободряющее…', msg_send: 'Отправить', msg_sent: 'Отправлено! Артём увидит 💚', msg_pending: 'Отправлено! Появится после проверки.', msg_closed: 'Сообщения сейчас закрыты.', msg_empty: 'Напиши первым!', reply: 'Артём',
      places: 'Места на маршруте', km_mark: '{km} км', passed: 'пройдено ✓', ahead: 'впереди', known_for: 'Чем известно', fun_fact: 'Интересно', ai_more: '✨ Расскажи ещё', ai_note: 'Сгенерировано ИИ — возможны неточности', ai_fail: 'ИИ сейчас отдыхает. Попробуй позже!', loading: 'Загрузка…',
      fresh_pos: 'Позиция на {t} HKT · задержка {n} мин', fresh_none: 'Позиция ещё не передана. Отображается с задержкой {n} мин.', fresh_zone: 'Рядом со стартом/финишем — точная позиция скрыта.', fresh_stale: 'Нет новых данных GPS уже {d}. Возможно, пропал сигнал — трекер догрузит.', fresh_paused: 'Артём поставил трансляцию на паузу.', conn: 'Проблема со связью — повторяю…',
      report: 'Итоги экспедиции', walked_in: 'пройдено за {d}', of_route: '{p}% исходного маршрута',
      foot1: 'Личный челлендж Артёма — не официальное соревнование. Позиция показывается с задержкой и скрыта у старта/финиша.', powered: 'HK Around',
      sf: 'Старт / финиш — Пок Фу Лам', you_here: 'Артём · {t} HKT',
    },
    zh: {
      layer_mem: '💭 回憶', mem_kicker: '💭 Artem 到過這裡', k_joke: '趣味', all_stages: '全部路段', up_next: 'Artem 接下來會經過', passing: '📍 Artem 正經過 {place}', new_stories: '解鎖了 {n} 個新故事，點擊閱讀', bell_inpage: '提示會在本頁顯示', bell_on: '🔔 已開啟提示：Artem 經過地點時會通知你', meet_title: '認識 Artem', meet_text: '一個人，一個島，很長的一天。跟著地圖上的點，讀讀故事，為他打氣！', discover: '探索香港島', random: '🎲 隨機驚喜', all: '全部', k_legend: '傳說', k_history: '歷史', k_stat: '數字', k_nature: '自然', k_food: '美食', k_tip: '貼士', k_personal: 'Artem', k_ai: 'AI', k_guide: '指南', guides: '本地指南與閱讀', layer_stories: '故事', stories_none: 'Artem 走得越遠，解鎖越多故事。', ai_badge: '✨ AI', curated_badge: 'HK Around', personal_badge: 'Artem 分享',
      title: '一日環島 · 香港島', sub: '一個島。一天。一個挑戰。', date: '2026年12月12日',
      st_ready: '準備中', st_in_progress: '進行中', st_resting: '休息中', st_completed: '完成！', st_ended_early: '提早結束',
      delayed: '直播 · 延遲{n}分鐘', paused: '直播已暫停',
      whole_route: '全島', latest: 'Artem 在哪？', layer_map: '地圖', layer_terrain: '地形',
      start_in: '距離出發', planned_start: '04:00 HKT 薄扶林出發 · 逆時針', starting_soon: '即將出發',
      route_progress: '環島進度', remaining: '尚餘', progress_note: '沿原路線已確認的進度。', skipped_note: '{km} 已跳過，不計算。', off_route: '暫時偏離路線，進度暫停。',
      dist: '已走', dist_h: 'GPS 記錄', plan: '全程', plan_h: '環島一圈', elapsed: '時間', not_started: '未開始', started: '{t} 出發',
      moving: '移動時間', moving_h: 'GPS', speed: '速度', speed_h: '移動平均', overall: '整體 {v}', finish: '完成', estimated: '預計', need_data: '預計 · 數據不足', finished: '已完成', ended: '已結束',
      elev: '爬升', elev_route: '共約 {v} 米', elev_plan: '計劃 · GPX', na: '沒有可靠數據', last: '最後更新', no_data: '尚無數據',
      current_stage: '目前', next_cp: '下一站', to_go: '尚餘 {km}', target: '目標 {t}',
      stages: '路段', target_times: '目標時間 HKT', now: '現在', skipped: '已跳過',
      journal: '探險日誌', no_entries: '探險期間日誌會在這裡出現。', no_entries_live: '暫無日誌，更新延遲 {n} 分鐘。', show_on_map: '在地圖顯示', open_link: '影片 / 連結 ↗',
      share: '分享', share_copied: '已複製連結 ✓', view_route: '查看路線',
      cheer_title: '為 Artem 打氣', cheer_sub: '按一下送上能量——他每個都看得到。', msg_title: '給 Artem 的留言', msg_name: '你的名字', msg_text: '寫一句鼓勵的話…', msg_send: '送出', msg_sent: '已送出！Artem 會看到 💚', msg_pending: '已送出！審核後顯示。', msg_closed: '留言暫時關閉。', msg_empty: '來做第一個留言的人吧！', reply: 'Artem',
      places: '沿途景點', km_mark: '第 {km} 公里', passed: '已經過 ✓', ahead: '前方', known_for: '特色', fun_fact: '趣聞', ai_more: '✨ 再多說一點', ai_note: 'AI 生成，可能有誤', ai_fail: 'AI 正在休息，稍後再試！', loading: '載入中…',
      fresh_pos: '{t} HKT 的位置 · 私隱延遲 {n} 分鐘', fresh_none: '尚未分享位置，位置延遲 {n} 分鐘顯示。', fresh_zone: '接近起點/終點，為保障私隱隱藏位置。', fresh_stale: '{d} 沒有新 GPS 數據，可能訊號不佳，稍後會補上。', fresh_paused: 'Artem 已暫停直播。', conn: '連線問題，重試中…',
      report: '探險報告', walked_in: '用時 {d}', of_route: '完成原路線 {p}%',
      foot1: 'Artem 的個人挑戰，並非正式比賽。位置有延遲，並在起點/終點附近隱藏。', powered: 'HK Around',
      sf: '起點 / 終點 — 薄扶林', you_here: 'Artem · {t} HKT',
    },
  };
  const STAGES = {
    ru: [['В ночь', 'Пок Фу Лам → Киберпорт → Ва Фу → Абердин'], ['Южное побережье', 'Дип-Уотер-Бэй → Репалс-Бэй → Стэнли'], ['В дикую природу', 'Стэнли → водохранилище Тай Там'], ['Дракон', 'То Тей Ван → Спина Дракона'], ['Перезагрузка', 'Бухта Большой Волны'], ['Назад в цивилизацию', 'Сиу Сай Ван → Чай Ван'], ['Восточная гавань', 'Шау Кей Ван → Куорри-Бэй → Норт-Пойнт'], ['Ночной Гонконг', 'Ваньчай → Сентрал'], ['Последняя миля', 'Сай Ин Пун → Кеннеди-Таун → Пок Фу Лам']],
    zh: [['走入黑夜', '薄扶林 → 數碼港 → 華富 → 香港仔'], ['南岸', '深水灣 → 淺水灣 → 赤柱'], ['走進山野', '赤柱 → 大潭水塘'], ['龍脊', '土地灣 → 龍脊'], ['中途補給', '大浪灣'], ['重返市區', '小西灣 → 柴灣'], ['東港', '筲箕灣 → 鰂魚涌 → 北角'], ['香港夜色', '灣仔 → 中環'], ['最後一里', '西營盤 → 堅尼地城 → 薄扶林']],
  };
  const CP = {
    ru: ['Абердин', 'Стэнли', 'Водохранилище Тай Там', 'Спина Дракона', 'Бухта Большой Волны', 'Чай Ван', 'Норт-Пойнт', 'Сентрал', 'Финиш — Пок Фу Лам'],
    zh: ['香港仔', '赤柱', '大潭水塘', '龍脊', '大浪灣', '柴灣', '北角', '中環', '終點 — 薄扶林'],
  };
  const pick = () => {
    const saved = localStorage.getItem('hk_lang');
    if (saved && S[saved]) return saved;
    const n = (navigator.language || 'en').toLowerCase();
    return n.startsWith('ru') ? 'ru' : n.startsWith('zh') ? 'zh' : 'en';
  };
  let lang = pick();
  const t = (k, vars) => {
    let s = (S[lang] && S[lang][k]) || S.en[k] || k;
    if (vars) for (const [a, b] of Object.entries(vars)) s = s.replace(`{${a}}`, b);
    return s;
  };
  window.I18N = {
    t, get lang() { return lang; },
    set(l) { if (S[l]) { lang = l; localStorage.setItem('hk_lang', l); document.documentElement.lang = l === 'zh' ? 'zh-Hant-HK' : l; } },
    stage(seq, fallbackTitle, fallbackRoute) { const x = STAGES[lang] && STAGES[lang][seq - 1]; return x ? { title: x[0], route: x[1] } : { title: fallbackTitle, route: fallbackRoute }; },
    cp(seq, fallback, isDefaultName) { const x = isDefaultName && CP[lang] && CP[lang][seq - 1]; return x || fallback; },
    tr(obj) { if (!obj) return ''; if (typeof obj === 'string') return obj; return obj[lang] || obj.en || ''; },
  };
  document.documentElement.lang = lang === 'zh' ? 'zh-Hant-HK' : lang;
})();
