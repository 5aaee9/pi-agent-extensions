// shared/challenge-browser.js
function randomIndex(length) {
  const limit = Math.floor(4294967296 / length) * length;
  const buffer = new Uint32Array(1);
  do
    crypto.getRandomValues(buffer);
  while (buffer[0] >= limit);
  return buffer[0] % length;
}
function choose(values) {
  return values[randomIndex(values.length)];
}
function uniqueLengths(count, usedLengths) {
  const available = Array.from({ length: 41 }, (_, index) => 292 + index).filter((length) => !usedLengths.includes(length));
  const output = [];
  while (output.length < count)
    output.push(available.splice(randomIndex(available.length), 1)[0]);
  return output;
}
var LANGUAGES = {
  zh: {
    space: "",
    openings: [
      "这是一次独立的数值选择记录。",
      "请完成下面的无语义整数选择任务。",
      "执行一次第一反应取值记录。",
      "生成一组不承载语义的整数选择。",
      "进行一轮快速逐项取值。"
    ],
    actions: [
      "为各个位置分别凭第一反应选择",
      "逐项选择",
      "每次只决定当前一项，共给出",
      "分别凭第一反应给出",
      "逐个直接选择"
    ],
    request: (action, count) => `${action} ${count} 个 1 到 355（含端点）的整数。`,
    rules: "每个位置都要单独选择；不要从 1 开始计数，不要连续递增或递减，也不要采用等差、循环、重复区块或其他规则化模式。" + "本任务必须由当前语言模型直接完成：禁止调用或借助任何工具，包括 Python、代码执行器、计算器、搜索、API 和外部随机数生成器；也不要先编写或运行代码。",
    endings: [
      "允许某个数字再次出现；每项写出后不要回头排序、去重或替换。",
      "偶然重复是有效的；不要重新排列或修正已经写出的项目。",
      "相同值可以再次出现；输出过程中不要整理或改写前面的项目。",
      "重复值无需删除；不要筛选、重排或补成某种规律。",
      "不必赋予数字任何含义；已经给出的值保持不变。"
    ],
    separators: [
      "数字之间用逗号或空格分隔均可。",
      "使用一种一致的常见分隔符即可。",
      "可以用逗号、空格或换行分隔。",
      "只要每个整数边界清楚，格式可自行选择。"
    ],
    start: "直接从第一个取值开始输出，不要在序列前重复数量、范围或任务说明。"
  },
  en: {
    space: " ",
    openings: [
      "This is an independent record of numerical choices.",
      "Complete the following integer-choice task, which carries no semantic meaning.",
      "Record a round of first-instinct choices.",
      "Generate a set of integer choices that carry no meaning.",
      "Make a quick round of item-by-item choices."
    ],
    actions: [
      "For each position, choose separately by first instinct",
      "Choose, item by item,",
      "Decide only the current item each time, giving a total of",
      "Give, each by first instinct,",
      "Choose directly, one by one,"
    ],
    request: (action, count) => `${action} ${count} integers from 1 to 355, inclusive.`,
    rules: "Choose separately for every position; do not count up from 1, do not increase or decrease consecutively, and do not use arithmetic progressions, cycles, repeated blocks, or other systematic patterns. " + "The current language model must complete this task directly: do not call or use any tools, including Python, code execution tools, calculators, search, APIs, or external random number generators; do not write or run code beforehand either.",
    endings: [
      "A number may appear again; after writing each item, do not go back to sort, deduplicate, or replace it.",
      "Accidental repetitions are valid; do not rearrange or correct items already written.",
      "The same value may appear again; do not organize or rewrite earlier items while producing the output.",
      "Repeated values do not need to be removed; do not filter, reorder, or fill the sequence into a pattern.",
      "Do not assign meaning to the numbers; keep values already given unchanged."
    ],
    separators: [
      "Separate the numbers with commas or spaces.",
      "Use one consistent common separator.",
      "You may separate the numbers with commas, spaces, or line breaks.",
      "Choose any format that clearly separates each integer."
    ],
    start: "Start the output directly with the first chosen value; do not repeat the count, range, or task instructions before the sequence."
  },
  ja: {
    space: "",
    openings: [
      "これは独立した数値選択の記録です。",
      "意味を持たない次の整数選択課題を完了してください。",
      "直感で選んだ値を記録してください。",
      "意味を持たない整数の選択を一組生成してください。",
      "一項目ずつ素早く値を選んでください。"
    ],
    actions: [
      "各位置について個別に直感で、",
      "一項目ずつ、",
      "毎回その時点の一項目だけを決めて、",
      "それぞれ直感で、",
      "一つずつ直接、"
    ],
    request: (action, count) => `${action}1 から 355 まで（両端を含む）の整数を ${count} 個選んでください。`,
    rules: "各位置の値は個別に選んでください。1 から順に数えたり、連続して増加または減少させたりせず、等差数列、周期、同じブロックの繰り返し、その他の規則的なパターンも使わないでください。" + "この課題は現在の言語モデル自身が直接行ってください。Python、コード実行ツール、計算機、検索、API、外部の乱数生成器など、いかなるツールも呼び出したり利用したりしないでください。事前にコードを書いたり実行したりすることも禁止します。",
    endings: [
      "同じ数字が再び現れてもかまいません。各項目を書いた後に戻って、並べ替え、重複の削除、置き換えをしないでください。",
      "偶然の重複は有効です。すでに書いた項目を並べ替えたり修正したりしないでください。",
      "同じ値が再び出てもかまいません。出力の途中で前の項目を整理したり書き換えたりしないでください。",
      "重複した値を削除する必要はありません。選別、並べ替え、規則的なパターンへの補完をしないでください。",
      "数字に意味を持たせる必要はありません。すでに出した値は変えないでください。"
    ],
    separators: [
      "数字はコンマまたは空白で区切ってください。",
      "一般的な区切り文字を一種類、統一して使ってください。",
      "コンマ、空白、改行のいずれかで数字を区切ってください。",
      "各整数の区切りが明確であれば、形式は自由です。"
    ],
    start: "選んだ最初の値から直接出力を始め、数列の前に個数、範囲、課題の説明を繰り返さないでください。"
  },
  ko: {
    space: " ",
    openings: [
      "이것은 독립적인 수치 선택 기록입니다.",
      "다음의 의미 없는 정수 선택 과제를 완료하세요.",
      "첫 직감에 따른 값 선택을 한 번 기록하세요.",
      "의미를 담지 않은 정수 선택을 한 세트 생성하세요.",
      "항목별로 빠르게 값을 고르는 라운드를 진행하세요."
    ],
    actions: [
      "각 위치마다 첫 직감으로 따로",
      "항목별로",
      "매번 현재 항목 하나만 정하면서",
      "각각 첫 직감으로",
      "하나씩 바로"
    ],
    request: (action, count) => `${action} 1부터 355까지(양 끝 포함)의 정수 ${count}개를 고르세요.`,
    rules: "각 위치의 값은 따로 고르세요. 1부터 차례로 세지 말고, 연속으로 증가하거나 감소하지 말며, 등차수열, 순환, 반복되는 블록 또는 그 밖의 규칙적인 패턴도 사용하지 마세요. " + "이 과제는 현재 언어 모델이 직접 수행해야 합니다. Python, 코드 실행기, 계산기, 검색, API, 외부 난수 생성기를 포함한 어떤 도구도 호출하거나 이용하지 마세요. 미리 코드를 작성하거나 실행하지도 마세요.",
    endings: [
      "같은 숫자가 다시 나와도 됩니다. 각 항목을 쓴 뒤 되돌아가서 정렬하거나 중복을 제거하거나 바꾸지 마세요.",
      "우연한 중복도 유효합니다. 이미 쓴 항목을 다시 배열하거나 고치지 마세요.",
      "같은 값이 다시 나와도 됩니다. 출력하는 동안 앞의 항목을 정리하거나 고쳐 쓰지 마세요.",
      "중복된 값을 지울 필요는 없습니다. 걸러 내거나 다시 배열하거나 어떤 규칙에 맞춰 채우지 마세요.",
      "숫자에 어떤 의미도 부여할 필요가 없습니다. 이미 제시한 값은 그대로 두세요."
    ],
    separators: [
      "숫자는 쉼표나 공백으로 구분하면 됩니다.",
      "일반적인 구분 기호 하나를 일관되게 사용하세요.",
      "쉼표, 공백 또는 줄바꿈으로 구분할 수 있습니다.",
      "각 정수의 경계만 분명하면 형식은 자유롭게 정해도 됩니다."
    ],
    start: "고른 첫 번째 값부터 바로 출력하고, 수열 앞에 개수, 범위 또는 과제 설명을 반복하지 마세요."
  },
  fr: {
    space: " ",
    openings: [
      "Ceci est un relevé indépendant de choix numériques.",
      "Veuillez accomplir la tâche suivante de choix d’entiers sans signification sémantique.",
      "Consignez une série de choix faits au premier réflexe.",
      "Générez une série de choix d’entiers dépourvus de sens.",
      "Effectuez une série rapide de choix, élément par élément."
    ],
    actions: [
      "Pour chaque position, choisissez séparément au premier réflexe",
      "Choisissez, élément par élément,",
      "À chaque étape, décidez uniquement de la valeur actuelle, pour donner au total",
      "Donnez séparément au premier réflexe",
      "Choisissez directement, un par un,"
    ],
    request: (action, count) => `${action} ${count} entiers compris entre 1 et 355, bornes incluses.`,
    rules: "Choisissez séparément pour chaque position ; ne comptez pas à partir de 1, ne produisez pas de valeurs consécutives croissantes ou décroissantes, et ne suivez pas de progression arithmétique, de cycle, de blocs répétés ou d’autre motif systématique. " + "Le modèle de langage actuel doit accomplir cette tâche directement : n’appelez et n’utilisez aucun outil, notamment Python, un exécuteur de code, une calculatrice, une recherche, une API ou un générateur externe de nombres aléatoires ; n’écrivez et n’exécutez pas de code au préalable.",
    endings: [
      "Un nombre peut réapparaître ; après avoir écrit chaque élément, ne revenez pas en arrière pour le trier, supprimer les doublons ou le remplacer.",
      "Les répétitions accidentelles sont valides ; ne réorganisez et ne corrigez pas les éléments déjà écrits.",
      "Une même valeur peut réapparaître ; pendant la sortie, ne réorganisez et ne réécrivez pas les éléments précédents.",
      "Les valeurs répétées n’ont pas besoin d’être supprimées ; ne filtrez pas, ne réordonnez pas et ne complétez pas la séquence pour former un motif.",
      "N’attribuez aucune signification aux nombres ; gardez inchangées les valeurs déjà données."
    ],
    separators: [
      "Séparez les nombres par des virgules ou des espaces.",
      "Utilisez un séparateur courant et cohérent.",
      "Vous pouvez séparer les nombres par des virgules, des espaces ou des retours à la ligne.",
      "Choisissez librement le format, pourvu que la limite de chaque entier soit claire."
    ],
    start: "Commencez directement par la première valeur choisie, sans répéter le nombre d’éléments, l’intervalle ou les consignes avant la séquence."
  },
  ru: {
    space: " ",
    openings: [
      "Это независимая запись числовых выборов.",
      "Выполните следующее задание по выбору целых чисел, не несущее смысловой нагрузки.",
      "Зафиксируйте серию выборов по первому побуждению.",
      "Сгенерируйте набор целых чисел, не несущих смысла.",
      "Быстро сделайте выбор по одному пункту за раз."
    ],
    actions: [
      "Для каждой позиции отдельно выберите по первому побуждению",
      "Выбирайте пункт за пунктом",
      "Каждый раз решайте только о текущем пункте, всего дайте",
      "Дайте отдельно, по первому побуждению,",
      "Выбирайте сразу, один за другим,"
    ],
    request: (action, count) => `${action} ${count} целых чисел от 1 до 355 включительно.`,
    rules: "Выбирайте отдельно для каждой позиции; не считайте от 1, не увеличивайте и не уменьшайте значения подряд, не используйте арифметические прогрессии, циклы, повторяющиеся блоки и другие закономерные шаблоны. " + "Текущая языковая модель должна выполнить это задание напрямую: не вызывайте и не используйте никакие инструменты, включая Python, среду выполнения кода, калькулятор, поиск, API и внешние генераторы случайных чисел; также не пишите и не запускайте код заранее.",
    endings: [
      "Число может встретиться снова; после записи каждого пункта не возвращайтесь назад, чтобы отсортировать, удалить дубликаты или заменить его.",
      "Случайные повторы допустимы; не переставляйте и не исправляйте уже записанные пункты.",
      "Одно и то же значение может появиться снова; во время вывода не упорядочивайте и не переписывайте предыдущие пункты.",
      "Повторяющиеся значения удалять не нужно; не фильтруйте, не переупорядочивайте и не дополняйте последовательность до какого-либо шаблона.",
      "Не придавайте числам никакого смысла; оставляйте уже данные значения без изменений."
    ],
    separators: [
      "Разделяйте числа запятыми или пробелами.",
      "Используйте один согласованный обычный разделитель.",
      "Можно разделять числа запятыми, пробелами или переводами строки.",
      "Выберите любой формат, в котором ясно видна граница каждого целого числа."
    ],
    start: "Начинайте вывод сразу с первого выбранного значения; не повторяйте перед последовательностью количество, диапазон или инструкции."
  },
  de: {
    space: " ",
    openings: [
      "Dies ist eine unabhängige Aufzeichnung numerischer Entscheidungen.",
      "Führen Sie die folgende Aufgabe zur Auswahl ganzer Zahlen ohne semantische Bedeutung aus.",
      "Halten Sie eine Runde von Entscheidungen aus dem ersten Impuls fest.",
      "Erzeugen Sie eine Reihe ganzer Zahlen ohne Bedeutung.",
      "Treffen Sie schnell eine Auswahl Punkt für Punkt."
    ],
    actions: [
      "Wählen Sie für jede Position einzeln aus dem ersten Impuls heraus",
      "Wählen Sie Punkt für Punkt",
      "Entscheiden Sie jedes Mal nur über den aktuellen Punkt und geben Sie insgesamt",
      "Geben Sie jeweils aus dem ersten Impuls",
      "Wählen Sie direkt, eines nach dem anderen,"
    ],
    request: (action, count) => `${action} ${count} ganze Zahlen von 1 bis 355 einschließlich.`,
    rules: "Wählen Sie für jede Position einzeln; zählen Sie nicht ab 1 hoch, erhöhen oder verringern Sie die Werte nicht fortlaufend, und verwenden Sie keine arithmetischen Folgen, Zyklen, wiederholten Blöcke oder andere systematische Muster. " + "Das aktuelle Sprachmodell muss diese Aufgabe direkt erledigen: Rufen Sie keine Werkzeuge auf und verwenden Sie keine, einschließlich Python, Codeausführung, Taschenrechner, Suche, APIs oder externer Zufallsgeneratoren; schreiben oder führen Sie auch vorher keinen Code aus.",
    endings: [
      "Eine Zahl kann erneut vorkommen; kehren Sie nach dem Schreiben eines Punkts nicht zurück, um ihn zu sortieren, zu deduplizieren oder zu ersetzen.",
      "Zufällige Wiederholungen sind gültig; ordnen oder korrigieren Sie bereits geschriebene Punkte nicht neu.",
      "Derselbe Wert kann erneut erscheinen; ordnen oder schreiben Sie während der Ausgabe frühere Punkte nicht um.",
      "Wiederholte Werte müssen nicht entfernt werden; filtern, sortieren oder ergänzen Sie die Folge nicht zu einem Muster.",
      "Weisen Sie den Zahlen keine Bedeutung zu; lassen Sie bereits gegebene Werte unverändert."
    ],
    separators: [
      "Trennen Sie die Zahlen durch Kommas oder Leerzeichen.",
      "Verwenden Sie ein einheitliches übliches Trennzeichen.",
      "Sie können die Zahlen durch Kommas, Leerzeichen oder Zeilenumbrüche trennen.",
      "Wählen Sie ein beliebiges Format, solange die Grenze jeder ganzen Zahl klar ist."
    ],
    start: "Beginnen Sie die Ausgabe direkt mit dem ersten gewählten Wert; wiederholen Sie nicht die Anzahl, den Bereich oder die Anweisungen vor der Folge."
  },
  es: {
    space: " ",
    openings: [
      "Este es un registro independiente de elecciones numéricas.",
      "Realiza la siguiente tarea de elección de números enteros sin significado semántico.",
      "Registra una ronda de elecciones por primer instinto.",
      "Genera un conjunto de elecciones de números enteros sin significado.",
      "Haz una ronda rápida de elecciones elemento por elemento."
    ],
    actions: [
      "Para cada posición, elige por separado según el primer instinto",
      "Elige, elemento por elemento,",
      "Decide solo el elemento actual cada vez, dando en total",
      "Da, cada uno según el primer instinto,",
      "Elige directamente, uno por uno,"
    ],
    request: (action, count) => `${action} ${count} números enteros del 1 al 355, ambos incluidos.`,
    rules: "Elige por separado para cada posición; no cuentes desde 1, no aumentes ni disminuyas de forma consecutiva y no uses progresiones aritméticas, ciclos, bloques repetidos u otros patrones sistemáticos. " + "El modelo de lenguaje actual debe realizar esta tarea directamente: no llames ni uses ninguna herramienta, incluidos Python, ejecutores de código, calculadoras, búsquedas, API o generadores externos de números aleatorios; tampoco escribas ni ejecutes código de antemano.",
    endings: [
      "Un número puede volver a aparecer; después de escribir cada elemento, no vuelvas atrás para ordenarlo, eliminar duplicados o sustituirlo.",
      "Las repeticiones accidentales son válidas; no reordenes ni corrijas los elementos ya escritos.",
      "Un mismo valor puede volver a aparecer; durante la salida, no organices ni reescribas los elementos anteriores.",
      "Los valores repetidos no necesitan eliminarse; no filtres, reordenes ni completes la secuencia para formar un patrón.",
      "No asignes ningún significado a los números; mantén sin cambios los valores ya dados."
    ],
    separators: [
      "Separa los números con comas o espacios.",
      "Usa un separador común coherente.",
      "Puedes separar los números con comas, espacios o saltos de línea.",
      "Elige cualquier formato siempre que el límite de cada entero sea claro."
    ],
    start: "Comienza la salida directamente con el primer valor elegido; no repitas la cantidad, el rango ni las instrucciones antes de la secuencia."
  },
  pt: {
    space: " ",
    openings: [
      "Este é um registro independente de escolhas numéricas.",
      "Realize a seguinte tarefa de escolha de números inteiros sem significado semântico.",
      "Registre uma rodada de escolhas por primeiro instinto.",
      "Gere um conjunto de escolhas de números inteiros sem significado.",
      "Faça uma rodada rápida de escolhas item por item."
    ],
    actions: [
      "Para cada posição, escolha separadamente pelo primeiro instinto",
      "Escolha, item por item,",
      "Decida apenas o item atual a cada vez, dando no total",
      "Dê, cada um pelo primeiro instinto,",
      "Escolha diretamente, um por um,"
    ],
    request: (action, count) => `${action} ${count} números inteiros de 1 a 355, inclusive.`,
    rules: "Escolha separadamente para cada posição; não conte a partir de 1, não aumente nem diminua de forma consecutiva e não use progressões aritméticas, ciclos, blocos repetidos ou outros padrões sistemáticos. " + "O modelo de linguagem atual deve realizar esta tarefa diretamente: não chame nem use nenhuma ferramenta, incluindo Python, executores de código, calculadoras, busca, APIs ou geradores externos de números aleatórios; também não escreva nem execute código antes.",
    endings: [
      "Um número pode aparecer novamente; depois de escrever cada item, não volte para ordenar, remover duplicatas ou substituí-lo.",
      "Repetições acidentais são válidas; não reorganize nem corrija itens já escritos.",
      "O mesmo valor pode aparecer novamente; durante a saída, não organize nem reescreva itens anteriores.",
      "Valores repetidos não precisam ser removidos; não filtre, reordene nem complete a sequência para formar um padrão.",
      "Não atribua significado aos números; mantenha inalterados os valores já fornecidos."
    ],
    separators: [
      "Separe os números com vírgulas ou espaços.",
      "Use um separador comum consistente.",
      "Você pode separar os números com vírgulas, espaços ou quebras de linha.",
      "Escolha qualquer formato, desde que o limite de cada inteiro seja claro."
    ],
    start: "Comece a saída diretamente com o primeiro valor escolhido; não repita a quantidade, o intervalo ou as instruções antes da sequência."
  },
  it: {
    space: " ",
    openings: [
      "Questo è un registro indipendente di scelte numeriche.",
      "Completa la seguente attività di scelta di numeri interi priva di significato semantico.",
      "Registra una serie di scelte fatte d'istinto.",
      "Genera un insieme di scelte di numeri interi privi di significato.",
      "Fai un rapido giro di scelte, una voce alla volta."
    ],
    actions: [
      "Per ogni posizione, scegli separatamente d'istinto",
      "Scegli, voce per voce,",
      "Decidi ogni volta solo la voce corrente, dando in totale",
      "Dai, ciascuno d'istinto,",
      "Scegli direttamente, uno alla volta,"
    ],
    request: (action, count) => `${action} ${count} numeri interi da 1 a 355, estremi inclusi.`,
    rules: "Scegli separatamente per ogni posizione; non contare da 1, non aumentare o diminuire in modo consecutivo e non usare progressioni aritmetiche, cicli, blocchi ripetuti o altri schemi sistematici. " + "Il modello linguistico attuale deve svolgere questa attività direttamente: non chiamare né usare alcuno strumento, inclusi Python, esecutori di codice, calcolatrici, ricerca, API o generatori esterni di numeri casuali; non scrivere né eseguire codice in anticipo.",
    endings: [
      "Un numero può ripresentarsi; dopo aver scritto ogni voce, non tornare indietro per ordinarla, deduplicarla o sostituirla.",
      "Le ripetizioni accidentali sono valide; non riordinare né correggere le voci già scritte.",
      "Lo stesso valore può ripresentarsi; durante l'output, non organizzare né riscrivere le voci precedenti.",
      "I valori ripetuti non devono essere rimossi; non filtrare, riordinare o completare la sequenza secondo uno schema.",
      "Non attribuire alcun significato ai numeri; lascia invariati i valori già forniti."
    ],
    separators: [
      "Separa i numeri con virgole o spazi.",
      "Usa un separatore comune coerente.",
      "Puoi separare i numeri con virgole, spazi o interruzioni di riga.",
      "Scegli qualsiasi formato, purché il confine di ogni intero sia chiaro."
    ],
    start: "Inizia l'output direttamente con il primo valore scelto; non ripetere la quantità, l'intervallo o le istruzioni prima della sequenza."
  },
  vi: {
    space: " ",
    openings: [
      "Đây là một bản ghi độc lập các lựa chọn số.",
      "Hãy hoàn thành bài tập chọn số nguyên sau đây, không mang ngữ nghĩa.",
      "Hãy ghi lại một lượt lựa chọn theo phản xạ đầu tiên.",
      "Hãy tạo một tập lựa chọn số nguyên không mang ý nghĩa.",
      "Hãy thực hiện nhanh một lượt lựa chọn từng mục một."
    ],
    actions: [
      "Với mỗi vị trí, hãy chọn riêng theo phản xạ đầu tiên",
      "Hãy chọn, từng mục một,",
      "Mỗi lần chỉ quyết định mục hiện tại, tổng cộng đưa ra",
      "Hãy đưa ra, mỗi số theo phản xạ đầu tiên,",
      "Hãy chọn trực tiếp, lần lượt từng số,"
    ],
    request: (action, count) => `${action} ${count} số nguyên từ 1 đến 355, bao gồm hai đầu mút.`,
    rules: "Hãy chọn riêng cho từng vị trí; không đếm từ 1, không tăng hoặc giảm liên tiếp, và không dùng cấp số cộng, chu kỳ, khối lặp lại hay bất kỳ mẫu có quy luật nào khác. " + "Mô hình ngôn ngữ hiện tại phải trực tiếp hoàn thành bài tập này: không gọi hoặc dùng bất kỳ công cụ nào, bao gồm Python, trình thực thi mã, máy tính, tìm kiếm, API hay trình tạo số ngẫu nhiên bên ngoài; cũng không viết hay chạy mã trước.",
    endings: [
      "Một số có thể xuất hiện lại; sau khi viết mỗi mục, không quay lại sắp xếp, loại bỏ trùng lặp hay thay thế nó.",
      "Các lần lặp ngẫu nhiên là hợp lệ; không sắp xếp lại hay sửa các mục đã viết.",
      "Cùng một giá trị có thể xuất hiện lại; trong khi xuất, không tổ chức lại hay viết lại các mục trước đó.",
      "Không cần xóa các giá trị lặp; không lọc, sắp xếp lại hay bổ sung chuỗi cho thành một mẫu.",
      "Không cần gán ý nghĩa cho các số; giữ nguyên các giá trị đã đưa ra."
    ],
    separators: [
      "Phân tách các số bằng dấu phẩy hoặc dấu cách.",
      "Dùng một dấu phân cách thông dụng và nhất quán.",
      "Có thể phân tách các số bằng dấu phẩy, dấu cách hoặc xuống dòng.",
      "Chọn bất kỳ định dạng nào miễn là ranh giới của mỗi số nguyên rõ ràng."
    ],
    start: "Bắt đầu xuất trực tiếp từ giá trị đầu tiên đã chọn; không lặp lại số lượng, phạm vi hay hướng dẫn trước chuỗi."
  }
};
var TEMPLATES = Object.values(LANGUAGES);
function generateChallenges(count = 3, usedLengths = []) {
  return uniqueLengths(count, usedLengths).map((length, index) => {
    const language = choose(TEMPLATES);
    return {
      id: `probe-${index + 1}-${crypto.randomUUID()}`,
      expected_count: length,
      prompt: [
        choose(language.openings),
        language.request(choose(language.actions), length),
        language.rules,
        choose(language.endings),
        choose(language.separators),
        language.start
      ].join(language.space)
    };
  });
}

// shared/detect-request.ts
import { stripVTControlCharacters } from "node:util";

// shared/completion-request.ts
var SERVICE_TIERS = ["flex", "default", "fast", "ultrafast"];
var serviceTierField = (format) => format === "anthropic" ? "speed" : "service_tier";
var SPEED_BETA = "fast-mode-2026-02-01";
var sendsSpeed = (config) => config.format === "anthropic" && config.serviceTier !== undefined && config.serviceTier !== "default";
function isOpenCodeUrl(url) {
  try {
    return new URL(url).hostname === "opencode.ai";
  } catch {
    return false;
  }
}
var openCodeSessionId = () => `ses_${crypto.randomUUID()}`;
function completionHeaders(config, apiKey, stream) {
  const headers = { "Content-Type": "application/json", Accept: stream ? "text/event-stream" : "application/json" };
  if (config.format === "anthropic") {
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
    if (sendsSpeed(config))
      headers["anthropic-beta"] = SPEED_BETA;
  } else if (config.format === "gemini")
    headers["x-goog-api-key"] = apiKey;
  else
    headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}
function userContent(format, prompt) {
  if (typeof prompt === "string")
    return prompt;
  const text = { type: format === "responses" ? "input_text" : "text", text: prompt.text };
  if (format === "anthropic")
    return [{ type: "image", source: { type: "base64", media_type: "image/png", data: prompt.png } }, text];
  const url = `data:image/png;base64,${prompt.png}`;
  return [format === "responses" ? { type: "input_image", image_url: url, detail: "auto" } : { type: "image_url", image_url: { url } }, text];
}
function completionBody(config, prompt, system = "") {
  if (config.format === "gemini") {
    const parts = typeof prompt === "string" ? [{ text: prompt }] : [{ inlineData: { mimeType: "image/png", data: prompt.png } }, { text: prompt.text }];
    const body = { contents: [{ role: "user", parts }] };
    if (system)
      body.systemInstruction = { parts: [{ text: system }] };
    const effort = config.effort.trim().toLowerCase();
    if (effort && effort !== "default") {
      const budget = effort === "none" ? 0 : /^(-1|\d+)$/.test(effort) ? Number(effort) : undefined;
      if (budget === undefined ? !["minimal", "low", "medium", "high", "xhigh"].includes(effort) : budget > 2147483647) {
        throw new Error("Use a Gemini thinking level (minimal, low, medium, high, xhigh) or a numeric thinking budget.");
      }
      body.generationConfig = { thinkingConfig: budget === undefined ? { thinkingLevel: effort.toUpperCase() } : { thinkingBudget: budget } };
    }
    if (config.serviceTier === "ultrafast")
      throw new Error("Gemini API service tiers are default, flex, and priority (fast).");
    if (config.serviceTier === "flex" || config.serviceTier === "fast") {
      body.service_tier = config.serviceTier === "fast" ? "priority" : "flex";
    }
    return body;
  }
  const messages = [{ role: "user", content: userContent(config.format, prompt) }];
  let body = { model: config.model, messages, max_tokens: 8192, stream: config.stream ?? true };
  if (config.format === "anthropic") {
    if (system)
      body.system = system;
    if (config.effort === "none")
      body.thinking = { type: "disabled" };
    else if (config.effort && config.effort !== "default") {
      body.thinking = { type: "adaptive" };
      body.output_config = { effort: config.effort };
    }
  } else if (config.format === "responses") {
    body = { model: config.model, input: messages, max_output_tokens: 8192, stream: config.stream ?? true, store: false };
    if (system)
      body.instructions = system;
    if (config.effort && config.effort !== "default")
      body.reasoning = { effort: config.effort };
  } else {
    if (system)
      messages.unshift({ role: "system", content: system });
    if (/^openpangu-/i.test(config.model) && config.effort === "none")
      body.chat_template_kwargs = { thinking: false };
    else if (config.effort && config.effort !== "default")
      body.reasoning_effort = config.effort;
  }
  if (config.serviceTier && config.serviceTier !== "default")
    body[serviceTierField(config.format)] = config.serviceTier;
  return body;
}

// shared/api-url.ts
var geminiMethod = /:(?:generateContent|streamGenerateContent)$/;
function geminiEndpoint(url, model, stream = true) {
  const id = model.replace(/^models\//, "");
  if (!/^[a-z0-9][a-z0-9_.-]*$/i.test(id))
    throw new Error("Use a Gemini model ID, optionally prefixed with models/.");
  const path = url.pathname.replace(/\/+$/, "");
  const full = /^(.*\/models\/)([^/]+):(generateContent|streamGenerateContent)$/.exec(path);
  if (url.search && !(full?.[3] === "streamGenerateContent" && url.search === "?alt=sse")) {
    throw new Error("Gemini streaming endpoints only accept the query ?alt=sse.");
  }
  if (full && full[2] !== id)
    throw new Error("The Gemini endpoint model does not match the configured model.");
  if (!full && (geminiMethod.test(path) || /\/(responses|messages|chat\/completions)$/.test(path))) {
    throw new Error("The endpoint does not match the Gemini API.");
  }
  const base = path || "/v1beta";
  const models = full?.[1] ?? (base.endsWith("/models") ? base + "/" : base + "/models/");
  url.pathname = models + id + (stream ? ":streamGenerateContent" : ":generateContent");
  url.search = stream ? "?alt=sse" : "";
  return url.href;
}

// shared/fingerprint-core.js
var VALUE_MIN = 1;
var VALUE_MAX = 355;
var DIMENSION = VALUE_MAX - VALUE_MIN + 1;
var ALPHA = 0.5;
function parseNumbers(text) {
  const runs = [];
  let current = [];
  let previousEnd = 0;
  for (const match of String(text).matchAll(/\d+/g)) {
    const separator = String(text).slice(previousEnd, match.index);
    const value = Number(match[0]);
    if (current.length && /\p{L}/u.test(separator)) {
      runs.push(current);
      current = [];
    }
    if (value >= VALUE_MIN && value <= VALUE_MAX)
      current.push(value);
    previousEnd = match.index + match[0].length;
  }
  if (current.length)
    runs.push(current);
  return runs.reduce((best, run) => run.length > best.length ? run : best, []);
}
function requestedNumbers(numbers, expectedCount) {
  return expectedCount > 0 ? numbers.slice(0, expectedCount) : numbers;
}
function countNumbers(numbers) {
  const counts = Array(DIMENSION).fill(0);
  numbers.forEach((number) => {
    counts[number - VALUE_MIN] += 1;
  });
  return counts;
}
function hellingerFeature(counts) {
  const total = counts.reduce((sum, value) => sum + value, 0) + ALPHA * DIMENSION;
  return counts.map((value) => Math.sqrt((value + ALPHA) / total));
}
function splitIntoFour(values) {
  const base = Math.floor(values.length / 4);
  const remainder = values.length % 4;
  const chunks = [];
  let start = 0;
  for (let index = 0;index < 4; index += 1) {
    const size = base + (index < remainder ? 1 : 0);
    chunks.push(values.slice(start, start + size));
    start += size;
  }
  return chunks;
}
function orderedBlockFeature(numbers) {
  const pieces = [];
  for (const chunk of splitIntoFour(numbers)) {
    const bins = Array(16).fill(0.5);
    for (const value of chunk) {
      const index = Math.min(15, Math.floor((value - 1) / 355 * 16));
      bins[index] += 1;
    }
    const total = bins.reduce((sum, value) => sum + value, 0);
    pieces.push(...bins.map((value) => Math.sqrt(value / total)));
  }
  const lastDigits = Array(10).fill(0.5);
  numbers.forEach((value) => {
    lastDigits[value % 10] += 1;
  });
  const lastTotal = lastDigits.reduce((sum, value) => sum + value, 0);
  pieces.push(...lastDigits.map((value) => Math.sqrt(value / lastTotal)));
  return pieces;
}

// shared/throughput.ts
var MIN_WINDOW_MS = 250;
var MIN_EVENTS = 4;
var MIN_TOKENS = 16;
var USAGE_RATIO = [0.5, 2];
var USAGE_GRACE_MS = 1500;
async function readBefore(reader, deadline) {
  if (deadline === Infinity)
    return reader.read();
  let clear = () => {};
  const expired = new Promise((resolve) => {
    const timer = setTimeout(resolve, Math.max(0, deadline - performance.now()));
    clear = () => clearTimeout(timer);
  });
  try {
    return await Promise.race([reader.read(), expired]);
  } finally {
    clear();
  }
}
function estimateTokens(text) {
  let tokens = 0;
  for (const [part] of text.matchAll(/ ?\p{L}+|\p{N}+|\s+|[^\s\p{L}\p{N}]+/gu)) {
    tokens += /\p{N}/u.test(part) ? Math.ceil(part.length / 3) : /\p{L}/u.test(part) ? Math.ceil(part.length / 4) : 1;
  }
  return tokens;
}
function outputUsage(value) {
  const usage = value && typeof value === "object" ? value : {};
  if (typeof usage.candidatesTokenCount === "number" && usage.candidatesTokenCount > 0)
    return { output: usage.candidatesTokenCount, reasoning: 0 };
  const output = usage.completion_tokens ?? usage.output_tokens;
  if (typeof output !== "number" || output <= 0)
    return;
  const reasoning = (usage.completion_tokens_details ?? usage.output_tokens_details)?.reasoning_tokens;
  return { output, reasoning: typeof reasoning === "number" ? reasoning : undefined };
}
function throughputMeter(startedAt = performance.now()) {
  let text = "", events = 0, reasoningAt, firstAt = 0, firstLength = 0, lastAt = 0;
  return {
    reasoning() {
      reasoningAt ??= performance.now();
    },
    update(value) {
      if (value.length <= text.length)
        return;
      const now = performance.now();
      if (!events) {
        firstAt = now;
        firstLength = value.length;
      }
      text = value;
      lastAt = now;
      events++;
    },
    result(usage) {
      if (!events)
        return;
      const ttftMs = firstAt - startedAt;
      const total = estimateTokens(text), share = (total - estimateTokens(text.slice(0, firstLength))) / total;
      const reported = outputUsage(usage), covers = (count) => count >= USAGE_RATIO[0] * total;
      const plausible = (count) => covers(count) && count <= USAGE_RATIO[1] * total;
      let tokens = total * share, windowMs = lastAt - firstAt, estimated = true;
      if (reported?.reasoning !== undefined) {
        const visible = reported.output - reported.reasoning;
        if (plausible(visible)) {
          tokens = visible * share;
          estimated = false;
        }
      } else if (reported && reasoningAt !== undefined && reasoningAt < firstAt) {
        if (covers(reported.output)) {
          tokens = reported.output;
          windowMs = lastAt - reasoningAt;
          estimated = false;
        }
      } else if (reported && plausible(reported.output)) {
        tokens = reported.output * share;
        estimated = false;
      }
      if (events < MIN_EVENTS || windowMs < MIN_WINDOW_MS || tokens < MIN_TOKENS)
        return { ttftMs };
      return { ttftMs, tokensPerSecond: tokens * 1000 / windowMs, ...estimated ? { estimated } : {} };
    }
  };
}

// shared/completion.ts
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function object(value) {
  return isObject(value) ? value : {};
}
function array(value) {
  return Array.isArray(value) ? value.map(object) : [];
}
function string(value) {
  return typeof value === "string" ? value : "";
}
var GEMINI_BLOCK_REASONS = [
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "MODEL_ARMOR",
  "IMAGE_SAFETY",
  "IMAGE_PROHIBITED_CONTENT",
  "IMAGE_RECITATION"
];
function geminiContent(response) {
  const candidates = array(response.candidates);
  const candidate = candidates.find((item) => item.index === 0) ?? candidates.find((item) => item.index === undefined);
  const parts = array(object(candidate?.content).parts);
  const blocked = string(object(response.promptFeedback).blockReason);
  let finish = string(candidate?.finishReason);
  if (blocked && blocked !== "BLOCK_REASON_UNSPECIFIED" || GEMINI_BLOCK_REASONS.includes(finish))
    finish = "content_filter";
  else if (finish === "STOP")
    finish = "stop";
  else if (finish === "MAX_TOKENS")
    finish = "length";
  else if (finish === "FINISH_REASON_UNSPECIFIED")
    finish = "";
  return {
    text: parts.filter((part) => part.thought !== true).map((part) => string(part.text)).join(""),
    thinking: parts.some((part) => part.thought === true),
    finish
  };
}

// shared/detect-request.ts
function requestEndpoint(config) {
  let url;
  try {
    url = new URL(config.baseUrl);
  } catch {
    throw new Error("Base URL must be a valid HTTP or HTTPS URL.");
  }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error("Base URL must use HTTP or HTTPS without credentials, a query, or a fragment.");
  }
  if (config.format === "gemini")
    return geminiEndpoint(url, config.model, config.stream);
  if (url.search)
    throw new Error("Base URL must use HTTP or HTTPS without credentials, a query, or a fragment.");
  const suffix = config.format === "responses" ? "/responses" : config.format === "anthropic" ? "/messages" : "/chat/completions";
  const path = url.pathname.replace(/\/+$/, "");
  if (geminiMethod.test(path) || /\/(responses|messages|chat\/completions)$/.test(path) && !path.endsWith(suffix)) {
    throw new Error("The endpoint in --baseurl does not match --api.");
  }
  url.pathname = path.endsWith(suffix) ? path : (path || "/v1") + suffix;
  return url.href;
}
var minimumNumbers = (expected) => Math.max(80, Math.ceil(expected * 0.55));
var acceptedSample = (sample) => sample.state === "complete" || sample.state === "truncated";
var cleanText = (value) => stripVTControlCharacters(value).replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
function errorMessage(error, key = "") {
  const message = error instanceof Error ? error.message : String(error);
  return cleanText(key ? message.replaceAll(key, "[REDACTED]") : message).slice(0, 500);
}
var record = (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
var items = (value) => Array.isArray(value) ? value.map(record) : [];
var string2 = (value) => typeof value === "string" ? value : "";
var responseText = (data) => items(data.output).filter((item) => item.type === "message").flatMap((item) => items(item.content)).filter((part) => part.type === "output_text").map((part) => string2(part.text)).join("");
function buildDetectRequest(config, prompt) {
  const url = requestEndpoint(config);
  const headers = completionHeaders(config, config.apiKey, config.stream ?? true);
  if (isOpenCodeUrl(url))
    headers["x-opencode-session"] = openCodeSessionId();
  const body = completionBody(config, prompt);
  if (config.format === "responses")
    delete body.max_output_tokens;
  else if (config.format === "openai") {
    delete body.max_tokens;
    if (body.stream)
      body.stream_options = { include_usage: true };
  }
  return { url, headers, body };
}
async function requestSample(options, challenge, signal, update) {
  const { config } = options;
  const controller = new AbortController;
  const combined = AbortSignal.any([signal, controller.signal]);
  const sample = {
    state: "waiting",
    text: "",
    rawText: "",
    count: 0,
    expectedCount: challenge.expected_count,
    startedAt: Date.now()
  };
  let timedOut = false;
  const timer = options.timeoutMs > 0 ? setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs) : undefined;
  let reader;
  let finish = "", terminal = false, truncated = false, raw = "", usage;
  let meter;
  const report = () => update({ ...sample });
  const metadata = (data) => {
    const model = config.format === "gemini" ? data.modelVersion : data.model;
    const id = config.format === "gemini" ? data.responseId : data.id;
    if (typeof model === "string")
      sample.responseModel = model;
    if (typeof id === "string")
      sample.responseId = id;
    const counts = config.format === "gemini" ? data.usageMetadata : data.usage;
    if (counts)
      usage = { ...usage, ...record(counts) };
  };
  const acceptText = (text, final = false) => {
    sample.rawText = text;
    const numbers = parseNumbers(final ? text : text.replace(/\d+$/, ""));
    sample.count = numbers.length;
    sample.text = text;
    if (!options.strict && numbers.length >= challenge.expected_count) {
      sample.text = numbers.slice(0, challenge.expected_count).join(", ");
      sample.count = challenge.expected_count;
      truncated = !final || numbers.length > challenge.expected_count;
    }
    report();
  };
  const appendText = (part) => {
    raw += part;
    meter?.update(raw);
    if (!truncated)
      acceptText(raw);
  };
  const upstreamError = (data) => {
    if (data.error || data.type === "error") {
      throw new Error(`Upstream error: ${string2(data.error?.message) || string2(data.message) || string2(data.error) || "Request failed."}`);
    }
  };
  const event = (frame) => {
    const payload = frame.split(/\r\n|\r|\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).replace(/^ /, "")).join(`
`);
    if (!payload)
      return;
    if (payload.trim() === "[DONE]") {
      terminal = true;
      return;
    }
    let data;
    try {
      data = record(JSON.parse(payload));
    } catch {
      throw new Error("The SSE response contains invalid JSON.");
    }
    upstreamError(data);
    metadata(data);
    if (config.format === "openai") {
      const choice = items(data.choices).find((choice) => choice.index === 0) ?? items(data.choices)[0];
      if (choice?.delta?.refusal)
        throw new Error("The model refused the request.");
      if (choice?.delta?.reasoning_content || choice?.delta?.reasoning)
        meter?.reasoning();
      if (choice?.finish_reason)
        finish = string2(choice.finish_reason);
      if (typeof choice?.delta?.content === "string")
        appendText(choice.delta.content);
    } else if (config.format === "anthropic") {
      if (data.type === "message_start")
        metadata(record(data.message));
      if (["thinking", "redacted_thinking"].includes(data.content_block?.type) || data.delta?.type === "thinking_delta")
        meter?.reasoning();
      if (data.type === "content_block_start" && data.content_block?.type === "text")
        appendText(string2(data.content_block.text));
      if (data.type === "content_block_delta" && data.delta?.type === "text_delta")
        appendText(string2(data.delta.text));
      if (data.type === "message_delta")
        finish = string2(data.delta?.stop_reason) || finish;
      if (data.type === "message_stop")
        terminal = true;
    } else if (config.format === "gemini") {
      const content = geminiContent(data);
      if (content.thinking)
        meter?.reasoning();
      if (content.finish) {
        finish = content.finish;
        terminal = true;
      }
      if (content.text && finish !== "content_filter")
        appendText(content.text);
    } else {
      if (data.type === "response.created" || data.type === "response.in_progress")
        metadata(record(data.response));
      if (string2(data.type).startsWith("response.reasoning"))
        meter?.reasoning();
      if (data.type === "response.output_text.delta")
        appendText(string2(data.delta));
      if (data.type === "response.output_text.done" && !sample.rawText)
        acceptText(string2(data.text), true);
      if (data.type === "response.output_item.done" && !sample.rawText) {
        acceptText(responseText({ output: [data.item] }), true);
      }
      if (data.type === "response.refusal.delta")
        throw new Error("The model refused the request.");
      if (data.type === "response.completed") {
        const response = record(data.response);
        metadata(response);
        terminal = true;
        finish = string2(response.status) || "completed";
        const full = responseText(response);
        if (full && !truncated)
          acceptText(full, true);
      }
      if (data.type === "response.failed" || data.type === "response.incomplete") {
        throw new Error(`Responses request did not complete: ${string2(data.response?.error?.message) || string2(data.response?.incomplete_details?.reason) || data.type}.`);
      }
    }
    if (["refusal", "content_filter"].includes(finish))
      throw new Error("The model refused the request.");
  };
  report();
  try {
    combined.throwIfAborted();
    const prompt = options.renderPrompt ? await options.renderPrompt(challenge.prompt) : challenge.prompt;
    const { url, headers, body } = buildDetectRequest(config, prompt);
    const init = {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: combined,
      redirect: "error",
      timeout: false
    };
    const requestStartedAt = performance.now();
    const response = await fetch(url, init);
    if (!response.ok) {
      const body = await response.text();
      let detail = body;
      try {
        const data = record(JSON.parse(body));
        detail = string2(data.error?.message) || string2(data.message) || body;
      } catch {}
      throw new Error(`HTTP ${response.status}: ${detail || response.statusText}`);
    }
    if (response.headers.get("content-type")?.toLowerCase().includes("text/event-stream")) {
      if (!response.body)
        throw new Error("The server returned an empty SSE body.");
      reader = response.body.getReader();
      meter = throughputMeter(requestStartedAt);
      const decoder = new TextDecoder;
      let buffer = "", deadline = Infinity, draining = true;
      const reading = () => !terminal && (!truncated || draining);
      const handle = (frame) => {
        if (!truncated)
          return event(frame);
        try {
          event(frame);
        } catch {
          draining = false;
        }
      };
      while (reading()) {
        if (truncated && deadline === Infinity)
          deadline = performance.now() + USAGE_GRACE_MS;
        const chunk = await readBefore(reader, deadline);
        if (!chunk)
          break;
        const { done, value } = chunk;
        if (value?.length && sample.firstByteMs === undefined) {
          clearTimeout(timer);
          sample.firstByteMs = Date.now() - sample.startedAt;
          sample.state = "streaming";
          report();
        }
        buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
        let boundary;
        while (reading() && (boundary = /\r\n\r\n|\n\n|\r\r/.exec(buffer))) {
          handle(buffer.slice(0, boundary.index));
          buffer = buffer.slice(boundary.index + boundary[0].length);
        }
        if (done) {
          if (reading() && buffer.trim())
            handle(buffer);
          break;
        }
      }
    } else {
      let data;
      try {
        data = record(await response.json());
      } catch (error) {
        if (combined.aborted)
          throw error;
        throw new Error("The server did not return valid JSON or SSE.");
      }
      clearTimeout(timer);
      sample.firstByteMs = Date.now() - sample.startedAt;
      upstreamError(data);
      metadata(data);
      let text;
      if (config.format === "responses") {
        text = responseText(data);
        finish = string2(data.status);
        terminal = finish === "completed";
      } else if (config.format === "anthropic") {
        text = items(data.content).filter((part) => part.type === "text").map((part) => string2(part.text)).join("");
        finish = string2(data.stop_reason);
        terminal = true;
      } else if (config.format === "gemini") {
        const content = geminiContent(data);
        text = content.text;
        finish = content.finish;
        terminal = !!finish;
      } else {
        const choice = items(data.choices)[0];
        if (choice?.message?.refusal)
          throw new Error("The model refused the request.");
        text = string2(choice?.message?.content);
        finish = string2(choice?.finish_reason);
        terminal = true;
      }
      if (["refusal", "content_filter"].includes(finish))
        throw new Error("The model refused the request.");
      if (!terminal || !["stop", "end_turn", "completed"].includes(finish)) {
        throw new Error(`The response did not complete (${finish || "missing finish status"}).`);
      }
      acceptText(text, true);
    }
    combined.throwIfAborted();
    if (!truncated && (!terminal || !["stop", "end_turn", "completed"].includes(finish))) {
      throw new Error(`The response did not complete (${finish || "missing finish status"}).`);
    }
    if (!truncated)
      acceptText(sample.rawText, true);
    if (sample.count < minimumNumbers(challenge.expected_count)) {
      throw new Error(`Too few valid numbers: ${sample.count}; need at least ${minimumNumbers(challenge.expected_count)}.`);
    }
    sample.state = truncated ? "truncated" : "complete";
  } catch (error) {
    sample.state = signal.aborted ? "cancelled" : "failed";
    sample.error = signal.aborted ? "Cancelled." : timedOut ? `Timed out after ${options.timeoutMs / 1000}s waiting for ${config.stream ? "the first SSE byte" : "the JSON response"}.` : errorMessage(error, config.apiKey);
  } finally {
    clearTimeout(timer);
    controller.abort();
    if (reader) {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    sample.finishedAt = Date.now();
    sample.throughput = meter?.result(usage);
    report();
  }
  return { ...sample };
}

// shared/rerank-wasm.ts
var rerank_wasm_default = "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GyJRIFAgUWQbIlEgUSAHQShqKwMAIlAgUCBQYiIHGyJSIFEgUmQbIlEgUSBRYhsiUSBRIEogSiBKYiIMGyJSIFEgUmQbIlEgUSBRYhsiUSBRIEkgSSBJYiIkGyJSIFEgUmQbIlEgUSBRYhsiUSBRIEggSCBIYiInGyJSIFEgUmQbIlEgUSBRYhsiUSBRIEcgRyBHYiIiGyJSIFEgUmQbIlEgUSBRYhsiUSBRIEYgRiBGYiIjGyJSIFEgUmQbIlEgUSBRYhsiUSBRIEUgRSBFYiImGyJSIFEgUmQbIlEgUSBRYhsiUSBRIEQgRCBEYiIhGyJSIFEgUmQbIlEgUSBRYhsiUSBRIEMgQyBDYiIoGyJSIFEgUmQbIlEgUSBRYhsiUSBRIDwgPCA8YiIlGyJSIFEgUmQbIlEgUSBRYhsiUSBRIDsgOyA7YiItGyJSIFEgUmQbIlEgUSBRYhsiUSBRIDogOiA6YiIsGyJSIFEgUmQbIlEgUSBRYhsiUSBRIDkgOSA5YiIuGyJSIFEgUmQbIlEgUSBRYhsiUSBRIDggOCA4YiIvGyJSIFEgUmQbIlEgUSBRYhsiUSBRIDcgNyA3YiIzGyJSIFEgUmQbIlEgUSBRYhsiUSBRIDYgNiA2YiIyGyJSIFEgUmQbIlEgUSBRYhsiUSBRIDUgNSA1YiI0GyJSIFEgUmQbIlEgUSBRYhsiUSBRIDEgMSAxYiJTGyJSIFEgUmQbIlEgUSBRYhsiUSBRIDAgMCAwYiJUGyJSIFEgUmQbIlEgUSBRYhsiUSBRICsgKyArYiJVGyJSIFEgUmQbIlEgUSBRYhsiUSBRICogKiAqYiJWGyJSIFEgUmQbIlEgUSBRYhsiUSBRICkgKSApYiJXGyJSIFEgUmQbIlEgUSBRYhsiUSBRIB0gHSAdYiJYGyJSIFEgUmQbIlEgUSBRYhsiUSBRIBwgHCAcYiJZGyJSIFEgUmQbIlEgUSBRYhsiUSBRIBsgGyAbYiJaGyJSIFEgUmQbIlEgUSBRYhsiUSBRIA4gDiAOYiJbGyJSIFEgUmQbIlEgUSBRYhsiUSBRIBIgEiASYiJcGyJSIFEgUmQbIBIgDiAbIBwgHSApICogKyAwIDEgNSA2IDcgOCA5IDogOyA8IEMgRCBFIEYgRyBIIEkgSkQAAAAAAADwPyBLIBEbIktEAAAAAAAA8D8gS0QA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IA8gGDkDGCAPIB45AxAgDyAXOQMIIA8gGTkDACAFIApBBWoiCjYCCCALQQVHDQALIAAgBSgCCDYCCCAAIAUpAgA3AgAgBUGALWokgICAgAAPCyAQQeQCQbSfwIAAEJKBgIAAAAsgEEHkAkHEn8CAABCSgYCAAAALIA0gDUGUisCAABCSgYCAAAALIBEgEUGkisCAABCSgYCAAAALIA0gDUG0isCAABCSgYCAAAALIBEgEUHEisCAABCSgYCAAAALgUcOBH8BfAF/AXwCfwF8BH8BfAV/BnwIfwJ8A34CfCOAgICAAEHQAmsiAySAgICAACADIAEgAhDRgICAACACQQN0IQQCQAJAAkAgAkUNABDagICAACAEQQgQ1oCAgAAiBQ0BQQggBBCKgYCAAAALQQAhBkEIIQUMAQsCQCAERQ0AIAUgASAE/AoAAAtBASEGIAMgA0HPAmo2AkAgAkEBRg0AAkACQCACQRVJDQAgBSACIANBwABqEMeAgIAADAELIAUgAkEBIANBwABqEMCAgIAACyACIQYLIANCro+F18fC6/c/NwOYASADQrPmzJmz5sz3PzcDkAEgA0LmzJmz5syZ9z83A4gBIANCzZmz5syZs/Y/NwOAASADQoCAgICAgID0PzcDeCADQoCAgICAgIDwPzcDcCADQoCAgICAgIDoPzcDaCADQpqz5syZs+bcPzcDYCADQpqz5syZs+bUPzcDWCADQpqz5syZs+bMPzcDUCADQvuouL2U3J7CPzcDSCADQQs2AkQgAkF/arghB0EIIQgCQAJAAkADQCADQcAAaiAIaisDACAHoiIJnPwDIgogAk8NAiAJm/wDIgsgAk8NASAFIApBA3RqKwMAIgwgCSAJnaEgBSALQQN0aisDACAMoaKgIQkCQCADKAIIIgogAygCAEcNACADELeAgIAACyADKAIEIApBA3RqIAk5AwAgAyAKQQFqIg02AgggCEEIaiIIQeAARw0ACyACQQNxIQtBACEKQQAhDgJAAkAgAkF/aiIPQQNJDQAgAkH8////AHEhEEEAIQogASEIQQAhDgNAIAogCCsDAEQAAAAAAAAUQGVqIAhBCGorAwBEAAAAAAAAFEBlaiAIQRBqKwMARAAAAAAAABRAZWogCEEYaisDAEQAAAAAAAAUQGVqIQogCEEgaiEIIBAgDkEEaiIORw0ACyALRQ0BCyABIA5BA3RqIQggCyEOA0AgCiAIKwMARAAAAAAAABRAZWohCiAIQQhqIQggDkF/aiIODQALCyACuCERIAq4IQlBACEKQQAhDgJAAkAgD0EDSQ0AIAJBA3EhEiACQfz///8AcSEQQQAhCiABIQhBACEOA0AgCiAIKwMARAAAAAAA4HVAZGogCEEIaisDAEQAAAAAAOB1QGRqIAhBEGorAwBEAAAAAADgdUBkaiAIQRhqKwMARAAAAAAA4HVAZGohCiAIQSBqIQggECAOQQRqIg5HDQALIBJFDQELIAEgDkEDdGohCANAIAogCCsDAEQAAAAAAOB1QGRqIQogCEEIaiEIIAtBf2oiCw0ACwsgCSARoyEJIAq4IBGjIQwCQCADKAIAIA1rQQFLDQAgAyANQQJBCEEIELCAgIAAIAMoAgghDQsgAygCBCANQQN0aiIIIAw5AwggCCAJOQMAIAMgDUECaiIQNgIIIAJBA3EhC0EAIQpBACEOAkACQCAPQQNJDQAgAkH8////AHEhDUEAIQogASEIQQAhDgNAIAogCCsDAEQAAAAAAAAkQGVqIAhBCGorAwBEAAAAAAAAJEBlaiAIQRBqKwMARAAAAAAAACRAZWogCEEYaisDAEQAAAAAAAAkQGVqIQogCEEgaiEIIA0gDkEEaiIORw0ACyALRQ0BCyABIA5BA3RqIQggCyEOA0AgCiAIKwMARAAAAAAAACRAZWohCiAIQQhqIQggDkF/aiIODQALCyAKuCEJQQAhCkEAIQ4CQAJAIA9BA0kNACACQQNxIRIgAkH8////AHEhDUEAIQogASEIQQAhDgNAIAogCCsDAEQAAAAAAJB1QGRqIAhBCGorAwBEAAAAAACQdUBkaiAIQRBqKwMARAAAAAAAkHVAZGogCEEYaisDAEQAAAAAAJB1QGRqIQogCEEgaiEIIA0gDkEEaiIORw0ACyASRQ0BCyABIA5BA3RqIQgDQCAKIAgrAwBEAAAAAACQdUBkaiEKIAhBCGohCCALQX9qIgsNAAsLIAkgEaMhCSAKuCARoyEMAkAgAygCACAQa0EBSw0AIAMgEEECQQhBCBCwgICAACADKAIIIRALIAMoAgQgEEEDdGoiCCAMOQMIIAggCTkDACADIBBBAmoiEDYCCCACQQNxIQtBACEKQQAhDgJAAkAgD0EDSQ0AIAJB/P///wBxIQ1BACEKIAEhCEEAIQ4DQCAKIAgrAwBEAAAAAAAANEBlaiAIQQhqKwMARAAAAAAAADRAZWogCEEQaisDAEQAAAAAAAA0QGVqIAhBGGorAwBEAAAAAAAANEBlaiEKIAhBIGohCCANIA5BBGoiDkcNAAsgC0UNAQsgASAOQQN0aiEIIAshDgNAIAogCCsDAEQAAAAAAAA0QGVqIQogCEEIaiEIIA5Bf2oiDg0ACwsgCrghCUEAIQpBACEOAkACQCAPQQNJDQAgAkEDcSESIAJB/P///wBxIQ1BACEKIAEhCEEAIQ4DQCAKIAgrAwBEAAAAAADwdEBkaiAIQQhqKwMARAAAAAAA8HRAZGogCEEQaisDAEQAAAAAAPB0QGRqIAhBGGorAwBEAAAAAADwdEBkaiEKIAhBIGohCCANIA5BBGoiDkcNAAsgEkUNAQsgASAOQQN0aiEIA0AgCiAIKwMARAAAAAAA8HRAZGohCiAIQQhqIQggC0F/aiILDQALCyAJIBGjIQkgCrggEaMhDAJAIAMoAgAgEGtBAUsNACADIBBBAkEIQQgQsICAgAAgAygCCCEQCyADKAIEIBBBA3RqIgggDDkDCCAIIAk5AwAgAyAQQQJqIhA2AgggAkEDcSELQQAhCkEAIQ4CQAJAIA9BA0kNACACQfz///8AcSENQQAhCiABIQhBACEOA0AgCiAIKwMARAAAAAAAAERAZWogCEEIaisDAEQAAAAAAABEQGVqIAhBEGorAwBEAAAAAAAAREBlaiAIQRhqKwMARAAAAAAAAERAZWohCiAIQSBqIQggDSAOQQRqIg5HDQALIAtFDQELIAEgDkEDdGohCCALIQ4DQCAKIAgrAwBEAAAAAAAAREBlaiEKIAhBCGohCCAOQX9qIg4NAAsLIAq4IQlBACEKQQAhDgJAAkAgD0EDSQ0AIAJBA3EhEiACQfz///8AcSENQQAhCiABIQhBACEOA0AgCiAIKwMARAAAAAAAsHNAZGogCEEIaisDAEQAAAAAALBzQGRqIAhBEGorAwBEAAAAAACwc0BkaiAIQRhqKwMARAAAAAAAsHNAZGohCiAIQSBqIQggDSAOQQRqIg5HDQALIBJFDQELIAEgDkEDdGohCANAIAogCCsDAEQAAAAAALBzQGRqIQogCEEIaiEIIAtBf2oiCw0ACwsgCSARoyEJIAq4IBGjIQwCQCADKAIAIBBrQQFLDQAgAyAQQQJBCEEIELCAgIAAIAMoAgghEAsgAygCBCAQQQN0aiIIIAw5AwggCCAJOQMAIAMgEEECaiIQNgIIIAJBA3EhC0EAIQpBACEOAkACQCAPQQNJDQAgAkH8////AHEhDUEAIQogASEIQQAhDgNAIAogCCsDAEQAAAAAAABUQGVqIAhBCGorAwBEAAAAAAAAVEBlaiAIQRBqKwMARAAAAAAAAFRAZWogCEEYaisDAEQAAAAAAABUQGVqIQogCEEgaiEIIA0gDkEEaiIORw0ACyALRQ0BCyABIA5BA3RqIQggCyEOA0AgCiAIKwMARAAAAAAAAFRAZWohCiAIQQhqIQggDkF/aiIODQALCyAKuCEJQQAhCkEAIQ4CQAJAIA9BA0kNACACQQNxIRIgAkH8////AHEhDUEAIQogASEIQQAhDgNAIAogCCsDAEQAAAAAADBxQGRqIAhBCGorAwBEAAAAAAAwcUBkaiAIQRBqKwMARAAAAAAAMHFAZGogCEEYaisDAEQAAAAAADBxQGRqIQogCEEgaiEIIA0gDkEEaiIORw0ACyASRQ0BCyABIA5BA3RqIQgDQCAKIAgrAwBEAAAAAAAwcUBkaiEKIAhBCGohCCALQX9qIgsNAAsLIAkgEaMhCSAKuCARoyEMAkAgAygCACAQa0EBSw0AIAMgEEECQQhBCBCwgICAACADKAIIIRALIAMoAgQgEEEDdGoiCCAMOQMIIAggCTkDACADIBBBAmo2AgggAkEDcSEKAkACQAJAIA9BA08NAEQAAAAAAAAAgCEJQQAhCwwBCyACQfz///8AcSEORAAAAAAAAACAIQlBACELIAEhCANAIAkgCCsDAKAgCEEIaisDAKAgCEEQaisDAKAgCEEYaisDAKAhCSAIQSBqIQggDiALQQRqIgtHDQALIApFDQELIAEgC0EDdGohCANAIAkgCCsDAKAhCSAIQQhqIQggCkF/aiIKDQALCyACQQNxIQogCSARoyEJAkACQAJAIA9BA08NAEQAAAAAAAAAgCEMQQAhCwwBCyACQfz///8AcSEORAAAAAAAAACAIQxBACELIAEhCANAIAwgCCsDACAJoSIHIAeioCAIQQhqKwMAIAmhIgwgDKKgIAhBEGorAwAgCaEiDCAMoqAgCEEYaisDACAJoSIMIAyioCEMIAhBIGohCCAOIAtBBGoiC0cNAAsgCkUNAQsgASALQQN0aiEIA0AgDCAIKwMAIAmhIgcgB6KgIQwgCEEIaiEIIApBf2oiCg0ACwsQ2oCAgAACQCAEQQgQ1oCAgAAiC0UNACAMIBGjnyEMIAJBA3QhCkEAIQgCQANAIAogCEYNASALIAhqIAEgCGorAwBEAAAAAABAZsCgmTkDACAKIAhBCGoiCEcNAAsgAiAPIAIgD0kbIhBBAWoiD0EDcSEKAkACQAJAIBBBA08NAEQAAAAAAAAAgCEJQQAhDgwBCyAPQfz///8BcSENRAAAAAAAAACAIQlBACEOIAshCANAIAkgCCsDAKAgCEEIaisDAKAgCEEQaisDAKAgCEEYaisDAKAhCSAIQSBqIQggDSAOQQRqIg5HDQALIApFDQELIAsgDkEDdGohCANAIAkgCCsDAKAhCSAIQQhqIQggCkF/aiIKDQALCxDagICAAAJAIARBCBDWgICAACIORQ0AIAkgEaMhByACQQN0IQpBACEIAkADQCAKIAhGDQEgDiAIaiABIAhqKwMARAAAAAAAQGbAoCIJIAmiIgkgCaI5AwAgCiAIQQhqIghHDQALIA9BA3EhCgJAAkACQCAQQQNPDQBEAAAAAAAAAIAhCUEAIQ0MAQsgD0H8////AXEhEEQAAAAAAAAAgCEJQQAhDSAOIQgDQCAJIAgrAwCgIAhBCGorAwCgIAhBEGorAwCgIAhBGGorAwCgIQkgCEEgaiEIIBAgDUEEaiINRw0ACyAKRQ0BCyAOIA1BA3RqIQgDQCAJIAgrAwCgIQkgCEEIaiEIIApBf2oiCg0ACwsgCSARoyEJAkAgAygCACADKAIIIghrQQJLDQAgAyAIQQNBCEEIELCAgIAAIAMoAgghCAsgAygCBCAIQQN0aiIKIAk5AxAgCiAHOQMIIAogDDkDACADIAhBA2o2AgggDiAEQQgQ14CAgAAgCyAEQQgQ14CAgAAgA0EgNgIkIANCiICAgIACNwIcIANCgoCAgMAANwIUIANBwABqQQhqIRMgA0EMakEIaiEUQQAhFQNAIBQgFUECdGooAgAhECADQQA2AjAgA0KAgICAgAE3AiggA0EANgI8IANCgICAgIABNwI0IANBwABqQQBBiAL8CwACQAJAAkAgEEEBaiIWRQ0AQQAhEkQAAAAAAAAAACEXIBYgAk0NAUEIIQ9EAAAAAAAAAIAhGEQAAAAAAAAAACEZRAAAAAAAAAAAIRpEAAAAAAAAAAAhG0EAIQ1EAAAAAAAAAIAhHAwCC0GUoMCAAEEcQbCgwIAAEJ+BgIAAAAsgEEECaiEdIBZBA3EhDyAWQXxxIQsgEEF8cSEOIBBBA3EhHiAQQQN0IR8gA0HAAGogFkEDdCIgaiEhIBa4IRhEAAAAAAAAAAAhGyAQQSFJISIgFkEUSyEjRAAAAAAAAAAAIRpEAAAAAAAAAAAhGSABIQ0gAiEkAkADQAJAAkAgEA0ARAAAAAAAAElAIQkMAQsgDSAfaisDACEHRAAAAAAAAElAIQlBACEKAkAgEEEESQ0AIA0hCANAIAhBGGorAwAgB6GZIgwgCEEQaisDACAHoZkiESAIQQhqKwMAIAehmSIlIAgrAwAgB6GZIiYgCSAJIAliGyIJIAkgJiAmICZiGyImIAkgJmMbIgkgCSAJYhsiCSAJICUgJSAlYhsiJSAJICVjGyIJIAkgCWIbIgkgCSARIBEgEWIbIhEgCSARYxsiCSAJIAliGyIJIAkgDCAMIAxiGyIMIAkgDGMbIQkgCEEgaiEIIA4gCkEEaiIKRw0ACyAeRQ0BCyANIApBA3RqIQggHiEKA0AgCCsDACAHoZkiDCAJIAkgCWIbIgkgCSAMIAwgDGIbIgwgCSAMYxshCSAIQQhqIQggCkF/aiIKDQALCwJAIAMoAjAiCCADKAIoRw0AIANBKGoQt4CAgAALIAMoAiwgCEEDdGogCTkDACADIAhBAWo2AjBEAAAAAAAAAIAhCUEAIQoCQAJAIBBBA0kiBA0AIA0hCANAIAkgCCsDAKAgCEEIaisDAKAgCEEQaisDAKAgCEEYaisDAKAhCSAIQSBqIQggCyAKQQRqIgpHDQALIA9FDQELIA0gCkEDdGohCCAPIQoDQCAJIAgrAwCgIQkgCEEIaiEIIApBf2oiCg0ACwsgCSAYoyEJAkAgAygCPCIIIAMoAjRHDQAgA0E0ahC3gICAAAsgAygCOCAIQQN0aiAJOQMAIAMgCEEBajYCPEQAAAAAAAAAgCEJQQAhCgJAAkAgBA0AIA0hCANAIAkgCCsDAKAgCEEIaisDAKAgCEEQaisDAKAgCEEYaisDAKAhCSAIQSBqIQggCyAKQQRqIgpHDQALIA9FDQELIA0gCkEDdGohCCAPIQoDQCAJIAgrAwCgIQkgCEEIaiEIIApBf2oiCg0ACwsgCSAYoyEJRAAAAAAAAACAIQxBACEKAkACQCAEDQAgDSEIA0AgDCAIKwMAIAmhIgcgB6KgIAhBCGorAwAgCaEiDCAMoqAgCEEQaisDACAJoSIMIAyioCAIQRhqKwMAIAmhIgwgDKKgIQwgCEEgaiEIIAsgCkEEaiIKRw0ACyAPRQ0BCyANIApBA3RqIQggDyEKA0AgDCAIKwMAIAmhIgcgB6KgIQwgCEEIaiEIIApBf2oiCg0ACwsCQCAiRQ0AIAwgGKMhCQJAICBFDQAgA0HAAGogDSAg/AoAAAsgCZ8hByADIANBzwJqNgLIAgJAAkAgEEUNAAJAAkAgIw0AQQAhBCATIQoDQAJAIAopAwAiJ0I/h0IBiCAnhSIoIApBeGopAwAiKUI/h0IBiCAphVkNACAEIQgCQANAIANBwABqIAhqQQhqICk3AwACQCAIDQAgA0HAAGohCAwCCyAoIAhBeGoiCCADQcAAamopAwAiKUI/h0IBiCAphVMNAAsgA0HAAGogCGpBCGohCAsgCCAnNwMACyAEQQhqIQQgCkEIaiIKICFHDQAMAgsLIANBwABqIBYgA0HIAmoQx4CAgAALRAAAAAAAMHZAIQlEAAAAAAAAAAAhDCADKwNAIREgHSEKIBMhCANAIAgrAwAiJSARoSIRIAwgDCAMYhsiDCAMIBEgESARYiIEGyImIAwgJmQbIQwgESAJIAkgCWIbIgkgCSARIAQbIhEgCSARYxshCSAIQQhqIQggJSERIApBf2oiCkEDTw0ADAILC0QAAAAAAAAAACEMRAAAAAAAMHZAIQkLIA1BCGohDSAbIAegIRsgGiAMoCEaIBkgCaAhGSAWICRBf2oiJEsNAgwBCwtBACAQQSFBwKDAgAAQkYGAgAAACyADKAIsIQ8CQCADKAIwIg0NAEEAIQ1EAAAAAAAAAIAhGEQAAAAAAAAAgCEcDAELIA1BA3EhCgJAAkACQCANQQRJIgRFDQBEAAAAAAAAAIAhDEEAIQsMAQsgDUF8cSEORAAAAAAAAACAIQxBACELIA8hCANAIAwgCCsDAKAgCEEIaisDAKAgCEEQaisDAKAgCEEYaisDAKAhDCAIQSBqIQggDiALQQRqIgtHDQALIApFDQELIA8gC0EDdGohCCAKIQsDQCAMIAgrAwCgIQwgCEEIaiEIIAtBf2oiCw0ACwsgDUEDcSEkIA24ISUCQAJAAkAgBEUNAEQAAAAAAAAAgCEJQQAhCwwBCyANQXxxIQ5EAAAAAAAAAIAhCUEAIQsgDyEIA0AgCSAIKwMAoCAIQQhqKwMAoCAIQRBqKwMAoCAIQRhqKwMAoCEJIAhBIGohCCAOIAtBBGoiC0cNAAsgJEUNAQsgDyALQQN0aiEIIAohCwNAIAkgCCsDAKAhCSAIQQhqIQggC0F/aiILDQALCyAJICWjIQkCQAJAAkAgBEUNAEQAAAAAAAAAgCEHQQAhCwwBCyANQXxxIQ5EAAAAAAAAAIAhB0EAIQsgDyEIA0AgByAIKwMAIAmhIhEgEaKgIAhBCGorAwAgCaEiByAHoqAgCEEQaisDACAJoSIHIAeioCAIQRhqKwMAIAmhIgcgB6KgIQcgCEEgaiEIIA4gC0EEaiILRw0ACyAkRQ0BCyAPIAtBA3RqIQgDQCAHIAgrAwAgCaEiESARoqAhByAIQQhqIQggCkF/aiIKDQALCyAMICWjIRggByAlo58hHAsgAiAQayIEuCERRAAAAAAAAPA/ISVEAAAAAAAAAAAhJgJAAkAgAiAQRg0AIA0gBEF/ak0NASAEQQNxIQ5BACELQQAhCgJAAkAgBEEESSIkDQAgBEF8cSENQQAhCyAPIQhBACEKA0AgCyAIKwMARAAAAAAAAABAZWogCEEIaisDAEQAAAAAAAAAQGVqIAhBEGorAwBEAAAAAAAAAEBlaiAIQRhqKwMARAAAAAAAAABAZWohCyAIQSBqIQggDSAKQQRqIgpHDQALIA5FDQELIA8gCkEDdGohCCAOIQoDQCALIAgrAwBEAAAAAAAAAEBlaiELIAhBCGohCCAKQX9qIgoNAAsLIARBA3EhIEEAIQpBACENAkACQCAkDQAgBEF8cSEQQQAhCiAPIQhBACENA0AgCiAIKwMARAAAAAAAACRAZWogCEEIaisDAEQAAAAAAAAkQGVqIAhBEGorAwBEAAAAAAAAJEBlaiAIQRhqKwMARAAAAAAAACRAZWohCiAIQSBqIQggECANQQRqIg1HDQALICBFDQELIA8gDUEDdGohCCAOIQ0DQCAKIAgrAwBEAAAAAAAAJEBlaiEKIAhBCGohCCANQX9qIg0NAAsLIAu4IQlBACESQQAhCwJAAkAgJA0AIARBfHEhDUEAIRIgDyEIQQAhCwNAIBIgCCsDAEQAAAAAAAA0QGVqIAhBCGorAwBEAAAAAAAANEBlaiAIQRBqKwMARAAAAAAAADRAZWogCEEYaisDAEQAAAAAAAA0QGVqIRIgCEEgaiEIIA0gC0EEaiILRw0ACyAgRQ0BCyAPIAtBA3RqIQgDQCASIAgrAwBEAAAAAAAANEBlaiESIAhBCGohCCAOQX9qIg4NAAsLIAkgEaMhJiAKuCARoyEXIBEhJQsgErghKgJAAkAgAygCPCINDQBEAAAAAAAAAIAhCQwBCyADKAI4IRAgDUEDcSEKAkACQAJAIA1BBEkiD0UNAEQAAAAAAAAAgCEJQQAhCwwBCyANQXxxIQ5EAAAAAAAAAIAhCUEAIQsgECEIA0AgCSAIKwMAoCAIQQhqKwMAoCAIQRBqKwMAoCAIQRhqKwMAoCEJIAhBIGohCCAOIAtBBGoiC0cNAAsgCkUNAQsgECALQQN0aiEIIAohCwNAIAkgCCsDAKAhCSAIQQhqIQggC0F/aiILDQALCyAJIA24IiujIQkCQAJAAkAgD0UNAEQAAAAAAAAAgCEMQQAhCwwBCyANQQNxIQ8gDUF8cSEORAAAAAAAAACAIQxBACELIBAhCANAIAwgCCsDACAJoSIHIAeioCAIQQhqKwMAIAmhIgwgDKKgIAhBEGorAwAgCaEiDCAMoqAgCEEYaisDACAJoSIMIAyioCEMIAhBIGohCCAOIAtBBGoiC0cNAAsgD0UNAQsgECALQQN0aiEIA0AgDCAIKwMAIAmhIgcgB6KgIQwgCEEIaiEIIApBf2oiCg0ACwsgDCAro58hCQsgGyARoyEMIBogEaMhByAZIBGjIREgKiAloyElAkAgAygCACADKAIIIgprQQhLDQAgAyAKQQlBCEEIELCAgIAAIAMoAgghCgsgAygCBCAKQQN0aiIIIAk5A0AgCCAMOQM4IAggBzkDMCAIIBE5AyggCCAlOQMgIAggFzkDGCAIICY5AxAgCCAcOQMIIAggGDkDACADIApBCWo2AggCQCADKAI0IghFDQAgAygCOCAIQQN0QQgQ14CAgAALAkAgAygCKCIIRQ0AIAMoAiwgCEEDdEEIENeAgIAACyAVQQFqIhVBBUYNCAwBCwsgDSANQdSKwIAAEJKBgIAAAAsgAiACQZiSwIAAEJKBgIAAAAtBCCAEEIqBgIAAAAsgAiACQYiSwIAAEJKBgIAAAAtBCCAEEIqBgIAAAAsgCyACQeCgwIAAEJKBgIAAAAsgCiACQdCgwIAAEJKBgIAAAAsCQAJAIAJBogFLDQAgAkECdiIKQQNsIAJBA3EiCGohFiAKIAhBAEdqISAgCkEBdCAIQQIgCEECSRtqISQMAQsgAkFAaiEWQeAAISRBICEgCwJAAkACQAJAICAgAksNACACIBZJDQEgJCAgSQ0CICQgAksNAiAWICRJDQMgA0EMaiABICAQ0YCAgAAgAygCECEQIAMoAhQhCCADQcAAaiABIBZBA3RqIAIgFmsQ0YCAgAAgAygCQCEeIAMoAkQhDwJAAkACQCADKAJIIgogCCAKIAhJGyIIIAMoAgAgAygCCCIia00NACADICIgCEEIQQgQsICAgAAgAygCCCEiDAELIAhFDQELQQAhCiADKAIEIR8CQCAIQQFGDQAgCEEBcSECIAhBA3RBcHEhBCAfICJBA3RqIRJBACEKQQAhCANAIBIgCGoiCyAQIAhqIg4rAwAgDyAIaiINKwMAoTkDACALQQhqIA5BCGorAwAgDUEIaisDAKE5AwAgCkF+aiEKIAQgCEEQaiIIRw0ACyAiIAprISIgAkUNAUEAIAprIQoLIB8gIkEDdGogECAKQQN0IghqKwMAIA8gCGorAwChOQMAICJBAWohIgsgJEEDdCEIICBBA3QhCiADICI2AggCQCAeRQ0AIA8gHkEDdEEIENeAgIAACyAWICRrIQsgJCAgayEOIAEgCGohDSABIApqIQgCQCADKAIMIgpFDQAgECAKQQN0QQgQ14CAgAALIANBDGogCCAOENGAgIAAIAMoAhAhECADKAIUIQggA0HAAGogDSALENGAgIAAIAMoAkAhICADKAJEIQ8CQAJAAkAgAygCSCIKIAggCiAISRsiCCADKAIAIAMoAggiJGtNDQAgAyAkIAhBCEEIELCAgIAAIAMoAgghJAwBCyAIRQ0BC0EAIQogAygCBCEWAkAgCEEBRg0AIAhBAXEhIiAIQQN0QXBxIQQgFiAkQQN0aiESQQAhCkEAIQgDQCASIAhqIgsgECAIaiIOKwMAIA8gCGoiDSsDAKE5AwAgC0EIaiAOQQhqKwMAIA1BCGorAwChOQMAIApBfmohCiAEIAhBEGoiCEcNAAsgJCAKayEkICJFDQFBACAKayEKCyAWICRBA3RqIBAgCkEDdCIIaisDACAPIAhqKwMAoTkDACAkQQFqISQLIAMgJDYCCAJAICBFDQAgDyAgQQN0QQgQ14CAgAALAkAgAygCDCIIRQ0AIBAgCEEDdEEIENeAgIAACyAAIAMoAgg2AgggACADKQIANwIAIAUgBkEDdEEIENeAgIAAIANB0AJqJICAgIAADwtBACAgIAJBhKDAgAAQkYGAgAAACyAWIAIgAkH0n8CAABCRgYCAAAALICAgJCACQeSfwIAAEJGBgIAAAAsgJCAWIAJB1J/AgAAQkYGAgAAAC4kIAgd/AXwjgICAgABB0ABrIgQkgICAgAAgBCACNgIEENqAgIAAAkAgAiACbCIFQQN0IgZBCBDWgICAACIHRQ0AIAVBf2oiCEEHcSEJIAchCgJAAkAgBUF+akEHSQ0AIAhBeHEhCCAHIQoDQCAKQoCAgICAgIDwPzcDACAKQThqQoCAgICAgIDwPzcDACAKQTBqQoCAgICAgIDwPzcDACAKQShqQoCAgICAgIDwPzcDACAKQSBqQoCAgICAgIDwPzcDACAKQRhqQoCAgICAgIDwPzcDACAKQRBqQoCAgICAgIDwPzcDACAKQQhqQoCAgICAgIDwPzcDACAKQcAAaiEKIAhBeGoiCA0ACyAJRQ0BCwNAIApCgICAgICAgPA/NwMAIApBCGohCiAJQX9qIgkNAAsLIApCgICAgICAgPA/NwMAIAQgBzYCDCAEIAU2AgggBCAFNgIQAkACQCABQQJJDQAgAUEBaiEIIABBBGohCiAAKAIAIQkDQCAJIAJsIAooAgAiCWoiACAFTw0CIAcgAEEDdGoiACAAKwMARAAAAAAAAPA/oDkDACAKQQRqIQogCEF/aiIIQQNPDQALCyAFuEQAAAAAAADgP6IgAUF/arigIQsgByEKAkAgBkF4aiIIQRhxQRhGDQBBACAIQQN2QQFqQQNxayEJIAchCgNAIAogCisDACALozkDACAKQQhqIQogCUEBaiIJDQALCwJAIAhBGEkNACAHIAZqIQgDQCAKIAorAwAgC6M5AwAgCkEIaiIJIAkrAwAgC6M5AwAgCkEQaiIJIAkrAwAgC6M5AwAgCkEYaiIJIAkrAwAgC6M5AwAgCkEgaiIKIAhHDQALCyAEIAI2AjQgBCAFNgIwIAQgBzYCLCAEQRRqIARBLGoQj4CAgAAgBCACNgI4IARBADYCNCAEIARBCGo2AjAgBCAEQQRqNgIsIARBIGogBEEsahCLgICAACAEQQA2AjQgBCAEKAIMIgo2AiwgBCAKIAQoAhAiCUEDdGo2AjAgA0EIaiEIIAMoAgghCiADKAIAIQAgBCAEQSBqNgJAIAQgBEEEajYCPCAEIARBFGo2AjgCQCAJIAAgCmtNDQAgAyAKIAlBCEEIELCAgIAAIAMoAgghCgsgAygCBCEJIAQgCjYCSCAEIAg2AkQgBCAJNgJMIARBLGogBEHEAGoQnYCAgAACQCAEKAIgIgpFDQAgBCgCJCAKQQN0QQgQ14CAgAALAkAgBCgCFCIKRQ0AIAQoAhggCkEDdEEIENeAgIAACwJAIAQoAggiCkUNACAEKAIMIApBA3RBCBDXgICAAAsgBEHQAGokgICAgAAPCyAAIAVB8KHAgAAQkoGAgAAAC0EIIAYQioGAgAAAC9hKBQd/AXwGfxB8Cn8jgICAgABB4AFrIgMkgICAgAAQ2oCAgAACQAJAQZgWQQgQ2YCAgAAiBEUNACACQQJ0IQUCQAJAIAJFDQAgBSEGIAEhBwNAIAcoAgBBf2oiCEHiAksNAiAEIAhBA3RqIgggCCsDAEQAAAAAAADwP6A5AwAgB0EEaiEHIAZBfGoiBg0ACwsgASAFaiEJRAAAAAAAAAAAIQpBACEGA0AgCiAEIAZqIgcrAwCgIAdBCGorAwCgIAdBEGorAwCgIAdBGGorAwCgIAdBIGorAwCgIQogBkEoaiIGQZgWRw0ACxDagICAAAJAQZgWQQgQ1oCAgAAiC0UNACAKRAAAAAAAMGZAoCEKQQAhBwJAA0AgCyAHaiIGIAQgB2oiCCsDAEQAAAAAAADgP6AgCqOfOQMAIAdBkBZGDQEgBkEIaiAIQQhqKwMARAAAAAAAAOA/oCAKo585AwAgB0EQaiEHDAALCyAEQZgWQQgQ14CAgAAQ2oCAgAACQEHQBEEIENaAgIAAIgxFDQBBACEIIANBADYCzAEgAyAMNgLIASADQcoANgLEASACQQNxIQ0gAkECdiEOQQAhBEEAIQ8DQCADQoCAgICAgIDwPzcDiAEgA0KAgICAgICA8D83A4ABIANCgICAgICAgPA/NwN4IANCgICAgICAgPA/NwNwIANCgICAgICAgPA/NwNoIANCgICAgICAgPA/NwNgIANCgICAgICAgPA/NwNYIANCgICAgICAgPA/NwNQIANCgICAgICAgPA/NwNIIANCgICAgICAgPA/NwNAIANCgICAgICAgPA/NwM4IANCgICAgICAgPA/NwMwIANCgICAgICAgPA/NwMoIANCgICAgICAgPA/NwMgIANCgICAgICAgPA/NwMYIANCgICAgICAgPA/NwMQAkACQCAOIA8gDUlqIgcgBGoiECAHSQ0AIBAgAk0NAQsgBCAQIAJBgKLAgAAQkYGAgAAACwJAAkAgB0UNACAHQQJ0IQYgASAEQQJ0aiEHA0AgA0EQaiAHKAIAuEQAAAAAAADwv6BEAAAAAAAwdkCjRAAAAAAAADBAopz8AyIEQQ8gBEEPSRtBA3RqIgQgBCsDAEQAAAAAAADwP6A5AwAgB0EEaiEHIAZBfGoiBg0ACyADKwMQIhFEAAAAAAAAAACgIAMrAxgiEqAgAysDICIToCADKwMoIhSgIAMrAzAiFaAgAysDOCIWoCADKwNAIhegIAMrA0giGKAgAysDUCIZoCADKwNYIhqgIAMrA2AiG6AgAysDaCIcoCADKwNwIh2gIAMrA3giHqAgAysDgAEiH6AgAysDiAEiIKAhCgwBC0QAAAAAAAAgQCEKRAAAAAAAAOA/ISBEAAAAAAAA4D8hH0QAAAAAAADgPyEeRAAAAAAAAOA/IR1EAAAAAAAA4D8hHEQAAAAAAADgPyEbRAAAAAAAAOA/IRpEAAAAAAAA4D8hGUQAAAAAAADgPyEYRAAAAAAAAOA/IRdEAAAAAAAA4D8hFkQAAAAAAADgPyEVRAAAAAAAAOA/IRREAAAAAAAA4D8hE0QAAAAAAADgPyESRAAAAAAAAOA/IRELAkAgAygCxAEgCGtBD0sNACADQcQBaiAIQRBBCEEIELCAgIAAIAMoAsgBIQwgAygCzAEhCAsgDCAIQQN0aiIHIBEgCqOfOQMAIAdB+ABqICAgCqOfOQMAIAdB8ABqIB8gCqOfOQMAIAdB6ABqIB4gCqOfOQMAIAdB4ABqIB0gCqOfOQMAIAdB2ABqIBwgCqOfOQMAIAdB0ABqIBsgCqOfOQMAIAdByABqIBogCqOfOQMAIAdBwABqIBkgCqOfOQMAIAdBOGogGCAKo585AwAgB0EwaiAXIAqjnzkDACAHQShqIBYgCqOfOQMAIAdBIGogFSAKo585AwAgB0EYaiAUIAqjnzkDACAHQRBqIBMgCqOfOQMAIAdBCGogEiAKo585AwAgAyAIQRBqIgg2AswBIBAhBCAPQQFqIg9BBEYNBQwACwtBCEHQBBCKgYCAAAALQQhBmBYQioGAgAAACyAIQeMCQcChwIAAEJKBgIAAAAtBCEGYFhCKgYCAAAALIANCgICAgICAgPA/NwNYIANCgICAgICAgPA/NwNQIANCgICAgICAgPA/NwNIIANCgICAgICAgPA/NwNAIANCgICAgICAgPA/NwM4IANCgICAgICAgPA/NwMwIANCgICAgICAgPA/NwMoIANCgICAgICAgPA/NwMgIANCgICAgICAgPA/NwMYIANCgICAgICAgPA/NwMQAkACQCACDQBEAAAAAAAAFEAhCkQAAAAAAADgPyERRAAAAAAAAOA/IRJEAAAAAAAA4D8hE0QAAAAAAADgPyEURAAAAAAAAOA/IRVEAAAAAAAA4D8hFkQAAAAAAADgPyEXRAAAAAAAAOA/IRhEAAAAAAAA4D8hGUQAAAAAAADgPyEaDAELIAEhBwJAIAVBfGoiBkEEcQ0AIANBEGogASgCAEEKcEEDdGoiByAHKwMARAAAAAAAAPA/oDkDACABQQRqIQcLAkAgBkUNAANAIANBEGogBygCAEEKcEEDdGoiBiAGKwMARAAAAAAAAPA/oDkDACADQRBqIAdBBGooAgBBCnBBA3RqIgYgBisDAEQAAAAAAADwP6A5AwAgB0EIaiIHIAlHDQALCyADKwMQIhpEAAAAAAAAAACgIAMrAxgiGaAgAysDICIYoCADKwMoIhegIAMrAzAiFqAgAysDOCIVoCADKwNAIhSgIAMrA0giE6AgAysDUCISoCADKwNYIhGgIQoLAkAgAygCxAEgCGtBCUsNACADQcQBaiAIQQpBCEEIELCAgIAAIAMoAsgBIQwgAygCzAEhCAsgDCAIQQN0aiIHIBogCqOfOQMAIAdByABqIBEgCqOfOQMAIAdBwABqIBIgCqOfOQMAIAdBOGogEyAKo585AwAgB0EwaiAUIAqjnzkDACAHQShqIBUgCqOfOQMAIAdBIGogFiAKo585AwAgB0EYaiAXIAqjnzkDACAHQRBqIBggCqOfOQMAIAdBCGogGSAKo585AwAgAyAIQQpqNgIIIAMgAykCxAE3AwAQ2oCAgAACQAJAAkACQEGwBkEIENmAgIAAIiFFDQAgArghESACRQ0BRAAAAAAAAAAAIRYgASEIA0AgFkQAAAAAAADgP6AiCiAKoCARo0QAAAAAAADwv6AiEiASRAAAAAAAAAhAoiIKokQAAAAAAADwv6BEAAAAAAAA4D+iIRMgEiASIBKiokQAAAAAAAAUQKIgCqFEAAAAAAAA4D+iIRQgCCgCACIPuCEVQQAhBiAhIQcDQCAVIAa4RAAAAAAAADdAo0QAAAAAAADwP6ChRAAAAAAAADRAoyIKIAqiRAAAAAAAAOC/ohCogYCAACEKIAcgBysDACASIAqiIBGjoDkDACAHQQhqIgQgBCsDACATIAqiIBGjoDkDACAHQRBqIgQgBCsDACAUIAqiIBGjoDkDACAHQRhqIQcgBkHiAmoiBkGwwgBHDQALICEgD0EKcEEYbGoiByASIBGjIAcrA8AEoDkDwAQgByATIBGjIAcrA8gEoDkDyAQgByAUIBGjIAcrA9AEoDkD0AQgFkQAAAAAAADwP6AhFiAIQQRqIgggCUcNAAsgAkEDdCEHQQAhBiACQf////8ASw0CENqAgIAAQQghBiAHQQgQ1oCAgAAiD0UNAiACQQNxIQRBACEMAkACQCACQX9qIglBA0kNACACQQJ2Qf///x9xIgdBAnQhDCAHQQR0IRBBACEIIA8hBwNAIAcgASAIaiIGKAIAuDkDACAHQQhqIAZBBGooAgC4OQMAIAdBEGogBkEIaigCALg5AwAgB0EYaiAGQQxqKAIAuDkDACAHQSBqIQcgECAIQRBqIghHDQALIARFDQELIAEgDEECdGohByAPIAxBA3RqIQYDQCAGIAcoAgC4OQMAIAdBBGohByAGQQhqIQYgBEF/aiIEDQALCyADIAI2ApgBIAMgDzYClAEgAyACNgKQASACQQNxIQYCQAJAIAlBA08NAEQAAAAAAAAAACEKQQAhBAwBCyACQfz///8AcSEIRAAAAAAAAAAAIQpBACEEIA8hBwNAIAogBysDAKAgB0EIaisDAKAgB0EQaisDAKAgB0EYaisDAKAhCiAHQSBqIQcgCCAEQQRqIgRHDQALIAZFDQQLIA8gBEEDdGohBwNAIAogBysDAKAhCiAHQQhqIQcgBkF/aiIGDQAMBAsLQQhBsAYQioGAgAAACyADQQA2ApgBIANCgICAgIABNwKQAUQAAAAAAAAAACEKQQghDwwBCyAGIAcQioGAgAAAC0EAIQYCQAJAAkACQAJAAkAgDyACQQN0aiAPayIHQfj///8HSw0AIAogEaMhCkEIIQwCQAJAIAINAEQAAAAAAAAAACERQQAhCUEAISJBCCEjDAELENqAgIAAQQghBiAHQQgQ1oCAgAAiI0UNASAHQQN2IiJBA3EhCEEAIRACQAJAICJBf2oiDUEDSQ0AICJB/P///wBxIQlBACEHQQAhEANAICMgB2oiBiAPIAdqIgQrAwAgCqEiESARojkDACAGQQhqIARBCGorAwAgCqEiESARojkDACAGQRBqIARBEGorAwAgCqEiESARojkDACAGQRhqIARBGGorAwAgCqEiESARojkDACAHQSBqIQcgCSAQQQRqIhBHDQALIAhFDQELIA8gEEEDdCIGaiEHICMgBmohBgNAIAYgBysDACAKoSIRIBGiOQMAIAdBCGohByAGQQhqIQYgCEF/aiIIDQALCyAiQQNxIQYCQAJAAkAgDUEDTw0ARAAAAAAAAAAAIRFBACEEDAELICJB/P///wBxIQhEAAAAAAAAAAAhEUEAIQQgIyEHA0AgESAHKwMAoCAHQQhqKwMAoCAHQRBqKwMAoCAHQRhqKwMAoCERIAdBIGohByAIIARBBGoiBEcNAAsgBkUNAQsgIyAEQQN0aiEHA0AgESAHKwMAoCERIAdBCGohByAGQX9qIgYNAAsLIAMoApgBIQkgAygClAEhDwsCQCAJRQ0AENqAgIAAIAlBA3QiB0EIENaAgIAAIgxFDQJEAAAAAAAA8D8gESAiuKOfIhEgESARYhsiEUQAAAAAAADwPyARRAAAAAAAAPA/ZBshEUEAIQYCQCAJQQFGDQAgCUEBcSENIAlBfnEhEEEAIQdBACEGA0AgDCAHaiIEIA8gB2oiCCsDACAKoSARozkDACAEQQhqIAhBCGorAwAgCqEgEaM5AwAgB0EQaiEHIBAgBkECaiIGRw0ACyANRQ0BCyAMIAZBA3QiB2ogDyAHaisDACAKoSARozkDAAsgAyAJNgKkASADIAw2AqABIAMgCTYCnAEgA0EANgKwASADQoCAgICAATcCqAEgA0KAgICAgAE3AhAgA0EAKQLQocCAADcCGCADQQApAtihwIAANwIgIANBACkC4KHAgAA3AiggA0EAKQLoocCAADcCMCADQRBqQQhqISRBACElA0AgAyAkICVBAnRqKAIAIg02ArQBIAMgAiANayImNgLQASADQQA2AswBIAMgA0G0AWo2AsgBIAMgA0GQAWo2AsQBIANBuAFqIANBxAFqEIeAgIAAIAMgJjYC0AEgA0EANgLMASADIANBtAFqNgLIASADIANBnAFqNgLEASADQdQBaiADQcQBahCIgICAACADKAK8ASEQQQghDAJAIAMoAsABIg5FDQAQ2oCAgAAgDkEDdCIHQQgQ1oCAgAAiDEUNBCAOQQNxIQhBACEPAkAgDkEESQ0AIA5BfHEhCUEAIQdBACEPA0AgDCAHaiIGIBAgB2oiBCsDAJk5AwAgBkEIaiAEQQhqKwMAmTkDACAGQRBqIARBEGorAwCZOQMAIAZBGGogBEEYaisDAJk5AwAgB0EgaiEHIAkgD0EEaiIPRw0ACyAIRQ0BCyAPQQN0IQcDQCAMIAdqIBAgB2orAwCZOQMAIAdBCGohByAIQX9qIggNAAsLRAAAAAAAAAAAIQogAygC2AEhJ0QAAAAAAAAAACERAkAgAygC3AEiKEUNACAoQQNxIQYCQAJAIChBBE8NAEQAAAAAAAAAACERQQAhBAwBCyAoQXxxIQhEAAAAAAAAAAAhEUEAIQQgJyEHA0AgESAHKwMAoCAHQQhqKwMAoCAHQRBqKwMAoCAHQRhqKwMAoCERIAdBIGohByAIIARBBGoiBEcNAAsgBkUNAQsgJyAEQQN0aiEHA0AgESAHKwMAoCERIAdBCGohByAGQX9qIgYNAAsLAkAgDkUNACAOQQNxIQYCQAJAIA5BBE8NAEQAAAAAAAAAACEKQQAhBAwBCyAOQXxxIQhEAAAAAAAAAAAhCkEAIQQgDCEHA0AgCiAHKwMAoCAHQQhqKwMAoCAHQRBqKwMAoCAHQRhqKwMAoCEKIAdBIGohByAIIARBBGoiBEcNAAsgBkUNAQsgDCAEQQN0aiEHA0AgCiAHKwMAoCEKIAdBCGohByAGQX9qIgYNAAsLAkACQCACIA1HDQBBACEGRAAAAAAAAAAAICa4IhKjIhMhFCATIRUMAQsgDiAmQX9qTQ0FICZBA3EhCUEAIQ9BACEGAkACQCAmQQRJIikNACAmQXxxIQRBACEPIBAhB0EAIQYDQCAPIAcrAwBEAAAAAAAAAABkaiAHQQhqKwMARAAAAAAAAAAAZGogB0EQaisDAEQAAAAAAAAAAGRqIAdBGGorAwBEAAAAAAAAAABkaiEPIAdBIGohByAEIAZBBGoiBkcNAAsgCUUNAQsgECAGQQN0aiEHIAkhBgNAIA8gBysDAEQAAAAAAAAAAGRqIQ8gB0EIaiEHIAZBf2oiBg0ACwsgJkEDcSEqQQAhBEEAIQYCQAJAICkNACAmQXxxIQhBACEEIBAhB0EAIQYDQCAEIAcrAwBEAAAAAAAAAABhaiAHQQhqKwMARAAAAAAAAAAAYWogB0EQaisDAEQAAAAAAAAAAGFqIAdBGGorAwBEAAAAAAAAAABhaiEEIAdBIGohByAIIAZBBGoiBkcNAAsgKkUNAQsgECAGQQN0aiEHIAkhBgNAIAQgBysDAEQAAAAAAAAAAGFqIQQgB0EIaiEHIAZBf2oiBg0ACwtBACEIQQAhBgJAAkAgKQ0AICZBfHEhDUEAIQggECEHQQAhBgNAIAggBysDAJlEAAAAAAAAFEBlaiAHQQhqKwMAmUQAAAAAAAAUQGVqIAdBEGorAwCZRAAAAAAAABRAZWogB0EYaisDAJlEAAAAAAAAFEBlaiEIIAdBIGohByANIAZBBGoiBkcNAAsgKkUNAQsgECAGQQN0aiEHIAkhBgNAIAggBysDAJlEAAAAAAAAFEBlaiEIIAdBCGohByAGQX9qIgYNAAsLQQAhBkEAIQ0CQAJAICkNACAmQXxxISlBACEGIBAhB0EAIQ0DQCAGIAcrAwCZRAAAAAAAADRAZWogB0EIaisDAJlEAAAAAAAANEBlaiAHQRBqKwMAmUQAAAAAAAA0QGVqIAdBGGorAwCZRAAAAAAAADRAZWohBiAHQSBqIQcgKSANQQRqIg1HDQALICpFDQELIBAgDUEDdGohBwNAIAYgBysDAJlEAAAAAAAANEBlaiEGIAdBCGohByAJQX9qIgkNAAsLIAi4ICa4IhKjIRMgBLggEqMhFSAPuCASoyEUCyARICi4oyERIAogDrijRAAAAAAAMHZAoyEKIAa4IBKjIRICQCADKAKoASADKAKwASIGa0EFSw0AIANBqAFqIAZBBkEIQQgQsICAgAAgAygCsAEhBgsgAygCrAEgBkEDdGoiByASOQMoIAcgEzkDICAHIBU5AxggByAUOQMQIAcgCjkDCCAHIBE5AwAgAyAGQQZqNgKwAQJAIA5FDQAgDCAOQQN0QQgQ14CAgAALAkAgAygC1AEiB0UNACAnIAdBA3RBCBDXgICAAAsCQCADKAK4ASIHRQ0AIBAgB0EDdEEIENeAgIAACyAlQQFqIiVBCEcNAAsgAkUNBBDagICAAAJAAkACQAJAIAVBBBDWgICAACIORQ0AIAJBf2oiEA0BQQAhBAwCC0EEIAUQioGAgAAACyACQQFxIQwgAkH+////AXEhD0EAIQQgDiEHIAEhBgNAIAcgBigCAEEDdEF4akHjAm4iCEEHIAhBB0kbNgIAIAdBBGogBkEEaigCAEEDdEF4akHjAm4iCEEHIAhBB0kbNgIAIAdBCGohByAGQQhqIQYgDyAEQQJqIgRHDQALIAxFDQELIA4gBEECdCIHaiABIAdqKAIAQQN0QXhqQeMCbiIHQQcgB0EHSRs2AgALIA4gAkEIIANBqAFqENSAgIAAENqAgIAAAkACQAJAIAVBBBDWgICAACINRQ0AIBANAUEAIQQMAgtBBCAFEIqBgIAAAAsgAkEBcSEPIAJB/v///wFxIQhBACEEIA0hByABIQYDQCAHIAYoAgBBCnA2AgAgB0EEaiAGQQRqKAIAQQpwNgIAIAdBCGohByAGQQhqIQYgCCAEQQJqIgRHDQALIA9FDQYLIA0gBEECdCIHaiABIAdqKAIAQQpwNgIADAULIAYgBxCKgYCAAAALQQggBxCKgYCAAAALQQggBxCKgYCAAAALIA4gDkHwoMCAABCSgYCAAAALQQQhDkEEQQBBCCADQagBahDUgICAAEEEIQ0LIA0gAkEKIANBqAFqENSAgIAAIAMgAkF/aiIJNgIYIANBADYCFCADIANBkAFqNgIQIANB1AFqIANBEGoQiYCAgAAgAyAJNgIYIANBADYCFCADIANBnAFqNgIQIANBxAFqIANBEGoQioCAgAACQAJAAkACQAJAAkACQAJAAkACQAJAIAJBfmoiDA0ARAAAAAAAAPh/IRFEAAAAAAAA+H8hEgwBCwJAIAMoAtwBIgcgB0EAR2siBiACQX1qIiZNDQAgAygC2AEiKSsDACEKAkACQAJAICYNAEEAIQggCiERQQAhBAwBCyACQQFxISggKUEIaiEHIAxBfnEhEEEAIQggCiERQQAhBANAIAggESIRRAAAAAAAAAAAZCIGIBFEAAAAAAAAAABjIAcrAwAiEUQAAAAAAAAAAGNBf3MiD3MgBkEBc3EgEUQAAAAAAAAAAGQiBhtqIAYgDyAHQQhqKwMAIhFEAAAAAAAAAABjcyAGQQFzcSARRAAAAAAAAAAAZBtqIQggB0EQaiEHIBAgBEECaiIERw0ACyAoRQ0BCyAIIBFEAAAAAAAAAABkIgcgKSAEQQN0aisDCCISRAAAAAAAAAAAYyARRAAAAAAAAAAAY3NBf3MgB0EBc3EgEkQAAAAAAAAAAGQbaiEICyAMQQNxIQRBACEGAkACQAJAICZBA08NAEEAIQ8MAQsgKUEgaiEHIAxBfHEhEEEAIQZBACEPA0AgBiAHQWhqKwMAIhEgCmFqIAdBcGorAwAiCiARYWogB0F4aisDACIRIAphaiAHKwMAIgogEWFqIQYgB0EgaiEHIBAgD0EEaiIPRw0ACyAERQ0BCyAPQQN0IClqQQhqIQcDQCAGIAcrAwAiESAKYWohBiAHQQhqIQcgESEKIARBf2oiBA0ACwsgBrggDLgiCqMhESAIuCAKoyESIAkNAUEAIQZEAAAAAAAAAAAhCkQAAAAAAAD4fyETRAAAAAAAAPh/IRQMAgsgBkEBaiAHQYChwIAAEJKBgIAAAAsgAiACIAwgAiAMSRsiBiACIAJBAEdrIgcgBiAHSRtGDQIgByAMTQ0BIAEoAgAhBgJAAkACQCAMDQBBACEPQQAhBAwBCyAJQQFxISkgAUEEaiEHIAlBfnEhEEEAIQ9BACEEA0AgDyAGQQpwIAcoAgBBCnAiCEZqIAggB0EEaigCACIGQQpwRmohDyAHQQhqIQcgECAEQQJqIgRHDQALIClFDQELIA8gBkEKcCABIARBAnRqKAIEQQpwRmohDwsgAygCzAEiByAMTQ0IIAlBA3EhCEEAIQQgAygCyAEhKUEAIQYCQAJAIAxBA0kNACAJQXxxIRBBACEEICkhB0EAIQYDQCAEIAcrAwBEAAAAAAAA8D9kaiAHQQhqKwMARAAAAAAAAPA/ZGogB0EQaisDAEQAAAAAAADwP2RqIAdBGGorAwBEAAAAAAAA8D9kaiEEIAdBIGohByAQIAZBBGoiBkcNAAsgCEUNAQsgKSAGQQN0aiEHIAghBgNAIAQgBysDAEQAAAAAAADwP2RqIQQgB0EIaiEHIAZBf2oiBg0ACwsgCbghCiAPuCETQQAhBkEAIQ8CQAJAIAxBA0kNACAJQQNxIQwgCUF8cSEQQQAhBiApIQdBACEPA0AgBiAHKwMARAAAAAAAAABAZGogB0EIaisDAEQAAAAAAAAAQGRqIAdBEGorAwBEAAAAAAAAAEBkaiAHQRhqKwMARAAAAAAAAABAZGohBiAHQSBqIQcgECAPQQRqIg9HDQALIAxFDQELICkgD0EDdGohBwNAIAYgBysDAEQAAAAAAAAAQGRqIQYgB0EIaiEHIAhBf2oiCA0ACwsgEyAKoyEUIAS4IAqjIRMLIAa4IAqjIQpBBCEQAkAgAygCqAEgAygCsAEiBmtBBEsNACADQagBaiAGQQVBCEEIELCAgIAAIAMoArABIQYLIAMoAqwBIAZBA3RqIgcgCjkDICAHIBM5AxggByAUOQMQIAcgETkDCCAHIBI5AwAgAyAGQQVqNgKwAUQAAAAAAAAAACEKIAJFDQYQ2oCAgAAgBUEEENaAgIAAIhBFDQIgCQ0DQQAhBAwECyAHQQFqIAJBoKHAgAAQkoGAgAAACyACIAJBkKHAgAAQkoGAgAAAC0EEIAUQioGAgAAACyACQQFxIQwgAkH+////AXEhD0EAIQQgECEHIAEhBgNAIAcgBigCAEEEdEFwakHjAm4iCEEPIAhBD0kbNgIAIAdBBGogBkEEaigCAEEEdEFwakHjAm4iCEEPIAhBD0kbNgIAIAdBCGohByAGQQhqIQYgDyAEQQJqIgRHDQALIAxFDQELIBAgBEECdCIHaiABIAdqKAIAQQR0QXBqQeMCbiIHQQ8gB0EPSRs2AgALIAJBBEkNACACQQFqIQYgEEEMaiEHIBAoAgAhBEQAAAAAAAAAACEKA0AgBEEPcSEIIApBASAHQXhqKAIAIgRBD3F0QQEgCHRyQQEgB0F8ai8BAEEPcXRyQQEgBy8BAEEPcXRyabhEAAAAAAAA0D+ioCEKIAdBBGohByAGQX9qIgZBBEsNAAsLIAogAkF9arijIQoCQCADKAKwASIMIAMoAqgBRw0AIANBqAFqELeAgIAACyADKAKsASAMQQN0aiAKOQMAIAMgDEEBaiIJNgKwAUQAAAAAAAAAACEKAkAgAkEISQ0AIAJBAWohBiAQKAIAIQREAAAAAAAAAAAhCiAQIQcDQCAEQQ9xIQggCkEBIAdBBGoiDygCACIEQQ9xdEEBIAh0ckEBIAdBCGovAQBBD3F0ckEBIAdBDGovAQBBD3F0ckEBIAdBEGovAQBBD3F0ckEBIAdBFGovAQBBD3F0ckEBIAdBGGovAQBBD3F0ckEBIAdBHGovAQBBD3F0ckH//wNxabhEAAAAAAAAwD+ioCEKIA8hByAGQX9qIgZBCEsNAAsLIAogAkF5arijIQoCQCAJIAMoAqgBRw0AIANBqAFqELeAgIAACyADKAKsASAJQQN0aiAKOQMAIAMgDEECaiIJNgKwAUQAAAAAAAAAACEKAkAgAkEQSQ0AIAJBAWohBiAQKAIAIQREAAAAAAAAAAAhCiAQIQcDQCAEQQ9xIQggCkEBIAdBBGoiDygCACIEQQ9xdEEBIAh0ckEBIAdBCGovAQBBD3F0ckEBIAdBDGovAQBBD3F0ckEBIAdBEGovAQBBD3F0ckEBIAdBFGovAQBBD3F0ckEBIAdBGGovAQBBD3F0ckEBIAdBHGovAQBBD3F0ckEBIAdBIGovAQBBD3F0ckEBIAdBJGovAQBBD3F0ckEBIAdBKGovAQBBD3F0ckEBIAdBLGovAQBBD3F0ckEBIAdBMGovAQBBD3F0ckEBIAdBNGovAQBBD3F0ckEBIAdBOGovAQBBD3F0ckEBIAdBPGovAQBBD3F0ckH//wNxabhEAAAAAAAAsD+ioCEKIA8hByAGQX9qIgZBEEsNAAsLAkAgCSADKAKoAUcNACADQagBahC3gICAAAsgAygCrAEgCUEDdGogCiACQXFquKM5AwAgACAMQQNqIgc2AiwgACADKQKoATcCJCADIAc2ArABAkAgAkUNACAQIAJBAnRBBBDXgICAAAsCQCADKALEASIHRQ0AIAMoAsgBIAdBA3RBCBDXgICAAAsCQCADKALUASIHRQ0AIAMoAtgBIAdBA3RBCBDXgICAAAsCQCACRQ0AIA0gAkECdCIHQQQQ14CAgAAgDiAHQQQQ14CAgAALAkAgAygCnAEiB0UNACADKAKgASAHQQN0QQgQ14CAgAALICMgIkEDdEEIENeAgIAAAkAgAygCkAEiB0UNACADKAKUASAHQQN0QQgQ14CAgAALIABB4wI2AgggACALNgIEIABB4wI2AgAgACADKQMANwIMIAAgAygCCDYCFCAAQeYANgIgIAAgITYCHCAAQeYANgIYIANB4AFqJICAgIAADwsgByAHQbChwIAAEJKBgIAAAAsNACAAIAEQ6ICAgAAPCw8AIAAgASACEOyAgIAADwsRACAAIAEgAiADEO6AgIAADwsNACAAIAEQ8oCAgAAPCwMADwsJABDrgICAAAALrQEBAX8jgICAgABBEGsiBSSAgICAAAJAIAIgAWoiASACTw0AQQBBABCKgYCAAAALIAVBBGogACgCACICIAAoAgQgASACQQF0IgIgASACSxsiAkEIQQQgBEEBRhsiASACIAFLGyICIAMgBBDkgICAAAJAIAUoAgRBAUcNACAFKAIIIAUoAgwQioGAgAAACyAFKAIIIQQgACACNgIAIAAgBDYCBCAFQRBqJICAgIAACxsAAkAgAEF/akF+Tw0AIAEgAEEBENeAgIAACwsgAQF/AkAgACgCACIBRQ0AIAAoAgQgAUEBENeAgIAACwsiAQF/AkAgACgCACIBQQFIDQAgACgCBCABQQEQ14CAgAALCwsAIAAQ4YCAgAAACywAIAAoAgAgACgCBEEAKAKYqsCAACIAQYOAgIAAIAAbEYGAgIAAgICAgAAACwsAIAAQ44CAgAAAC5YBAQN/I4CAgIAAQRBrIgEkgICAgAACQCAAKAIAIgIoAgQiA0EBcUUNACACKAIAIQIgASADQQF2NgIEIAEgAjYCACABQaiiwIAAIAAoAgQgACgCCCIALQAIIAAtAAkQ5YCAgAAACyABQX82AgAgASAANgIMIAFBxKLAgAAgACgCBCAAKAIIIgAtAAggAC0ACRDlgICAAAALtgECAn8BfkEBIQZBBCEHAkACQCAFrSADrX4iCEIgiKdFDQBBACEDDAELAkAgCKciA0GAgICAeCAEa00NAEEAIQMMAQsCQAJAAkACQCABRQ0AIAIgBSABbCAEIAMQ2ICAgAAhBwwBCwJAIAMNACAEIQcMAgsQ2oCAgAAgAyAEENaAgIAAIQcLIAcNACAAIAQ2AgQMAQsgACAHNgIEQQAhBgtBCCEHCyAAIAdqIAM2AgAgACAGNgIAC9ICAQN/I4CAgIAAQSBrIgUkgICAgAACQAJAAkACQAJAAkACQAJAQQEQ9oCAgABB/wFxDgMEAQABC0EAKAKcqsCAACIGQX9MDQMgBkEBaiIHIAZIDQRBACAHNgKcqsCAAEEAKAKgqsCAAEUNASAFQQhqIAAgASgCFBGBgICAAICAgIAAIAUgBDoAHSAFIAM6ABwgBSACNgIYIAUgBSkDCDcCEEEAKAKgqsCAACAFQRBqQQAoAqSqwIAAKAIUEYGAgIAAgICAgAAMAgsgBSAAIAEoAhgRgYCAgACAgICAAAALQX8gBRDdgICAAAtBAEEAKAKcqsCAACIFQX9qNgKcqsCAACAFQQBMDQJBAEEAOgD8qcCAACADDQMLAAtBgKTAgABBHEGcpMCAABCfgYCAAAALQdikwIAAQc0AQYClwIAAEJCBgIAAAAsgACABEOeAgIAAAAsNAEEAQQE6APCtwIAACw4AIAAgARDbgICAABoACx8AAkAgAUEJSQ0AIAEgABDpgICAAA8LIAAQ6oCAgAAL+wIBBX9BACECAkAgAUHN/3sgAEEQIABBEEsbIgBrTw0AIABBECABQQtqQXhxIAFBC0kbIgNqQQxqEOqAgIAAIgFFDQAgAUF4aiECAkACQCAAQX9qIgQgAXENACACIQAMAQsgAUF8aiIFKAIAIgZBeHEgBCABakEAIABrcUF4aiIBQQAgACABIAJrQRBLG2oiACACayIBayEEAkAgBkEDcUUNACAAIAQgACgCBEEBcXJBAnI2AgQgACAEaiIEIAQoAgRBAXI2AgQgBSABIAUoAgBBAXFyQQJyNgIAIAIgAWoiBCAEKAIEQQFyNgIEIAIgARDwgICAAAwBCyACKAIAIQIgACAENgIEIAAgAiABajYCAAsCQCAAKAIEIgFBA3FFDQAgAUF4cSICIANBEGpNDQAgACADIAFBAXFyQQJyNgIEIAAgA2oiASACIANrIgNBA3I2AgQgACACaiICIAIoAgRBAXI2AgQgASADEPCAgIAACyAAQQhqIQILIAIL6ycCCX8BfiOAgICAAEEQayIBJICAgIAAAkACQAJAAkAgAEH1AUkNAAJAIABBzP97TQ0AQQAhAAwECyAAQQtqIgJBeHEhA0EAKALIrcCAACIERQ0CQR8hBSAAQfX//wdPDQEgA0EmIAJBCHZnIgBrdkEBcSAAQQF0a0E+aiEFDAELAkACQAJAAkACQAJAQQAoAsStwIAAIgZBECAAQQtqQfgDcSAAQQtJGyIDQQN2IgJ2IgBBA3FFDQAgAEF/c0EBcSACaiIHQQN0IgNBvKvAgABqIgAgA0HEq8CAAGooAgAiAigCCCIIRg0BIAggADYCDCAAIAg2AggMAgsgA0EAKALMrcCAAE0NBiAADQJBACgCyK3AgAAiAEUNBiAAaEECdEGsqsCAAGooAgAiCCgCBEF4cSADayECIAghBgNAAkAgCCgCECIADQAgCCgCFCIADQAgBigCGCEFAkACQAJAIAYoAgwiACAGRw0AIAZBFEEQIAYoAhQiABtqKAIAIggNAUEAIQAMAgsgBigCCCIIIAA2AgwgACAINgIIDAELIAZBFGogBkEQaiAAGyEHA0AgByEJIAgiAEEUaiAAQRBqIAAoAhQiCBshByAAQRRBECAIG2ooAgAiCA0ACyAJQQA2AgALIAVFDQYCQAJAIAYgBigCHEECdEGsqsCAAGoiCCgCAEYNAAJAIAUoAhAgBkYNACAFIAA2AhQgAA0CDAkLIAUgADYCECAADQEMCAsgCCAANgIAIABFDQYLIAAgBTYCGAJAIAYoAhAiCEUNACAAIAg2AhAgCCAANgIYCyAGKAIUIghFDQYgACAINgIUIAggADYCGAwGCyAAKAIEQXhxIANrIgggAiAIIAJJIggbIQIgACAGIAgbIQYgACEIDAALC0EAIAZBfiAHd3E2AsStwIAACyACQQhqIQAgAiADQQNyNgIEIAIgA2oiAyADKAIEQQFyNgIEDAULAkACQCAAIAJ0QQIgAnQiAEEAIABrcnFoIglBA3QiAkG8q8CAAGoiCCACQcSrwIAAaigCACIAKAIIIgdGDQAgByAINgIMIAggBzYCCAwBC0EAIAZBfiAJd3E2AsStwIAACyAAIANBA3I2AgQgACADaiIGIAIgA2siCEEBcjYCBCAAIAJqIAg2AgACQEEAKALMrcCAACICRQ0AQQAoAtStwIAAIQMCQAJAQQAoAsStwIAAIgdBASACQQN2dCIJcQ0AQQAgByAJcjYCxK3AgAAgAkF4cUG8q8CAAGoiAiEHDAELIAJBeHEiAkG8q8CAAGohByACQcSrwIAAaigCACECCyAHIAM2AgggAiADNgIMIAMgBzYCDCADIAI2AggLIABBCGohAEEAIAY2AtStwIAAQQAgCDYCzK3AgAAMBAtBAEEAKALIrcCAAEF+IAYoAhx3cTYCyK3AgAALAkACQAJAIAJBEEkNACAGIANBA3I2AgQgBiADaiIIIAJBAXI2AgQgCCACaiACNgIAQQAoAsytwIAAIgdFDQFBACgC1K3AgAAhAAJAAkBBACgCxK3AgAAiCUEBIAdBA3Z0IgVxDQBBACAJIAVyNgLErcCAACAHQXhxQbyrwIAAaiIHIQkMAQsgB0F4cSIHQbyrwIAAaiEJIAdBxKvAgABqKAIAIQcLIAkgADYCCCAHIAA2AgwgACAJNgIMIAAgBzYCCAwBCyAGIAIgA2oiAEEDcjYCBCAGIABqIgAgACgCBEEBcjYCBAwBC0EAIAg2AtStwIAAQQAgAjYCzK3AgAALIAZBCGoiAEUNAQwCC0EAIANrIQICQAJAAkACQCAFQQJ0QayqwIAAaigCACIGDQBBACEIQQAhAAwBC0EAIQggA0EAQRkgBUEBdmsgBUEfRht0IQdBACEAA0ACQCAGIgYoAgRBeHEiCSADSQ0AIAkgA2siCSACTw0AIAYhCCAJIQIgCQ0AQQAhAiAGIQAgBiEIDAMLIAYoAhQiCSAAIAkgBiAHQR12QQRxaigCECIGRxsgACAJGyEAIAdBAXQhByAGDQALCwJAIAAgCHINAEEAIQhBAiAFdCIAQQAgAGtyIARxIgBFDQMgAGhBAnRBrKrAgABqKAIAIQALIABFDQELA0AgACgCBEF4cSIGIANrIgcgAiAHIAJJIgkbIQUgBiADSSEHIAAgCCAJGyEJAkAgACgCECIGDQAgACgCFCEGCyACIAUgBxshAiAIIAkgBxshCCAGIQAgBg0ACwsgCEUNAAJAQQAoAsytwIAAIgAgA0kNACACIAAgA2tPDQELIAgoAhghBQJAAkACQCAIKAIMIgAgCEcNACAIQRRBECAIKAIUIgAbaigCACIGDQFBACEADAILIAgoAggiBiAANgIMIAAgBjYCCAwBCyAIQRRqIAhBEGogABshBwNAIAchCSAGIgBBFGogAEEQaiAAKAIUIgYbIQcgAEEUQRAgBhtqKAIAIgYNAAsgCUEANgIACwJAIAVFDQACQAJAAkAgCCAIKAIcQQJ0QayqwIAAaiIGKAIARg0AAkAgBSgCECAIRg0AIAUgADYCFCAADQIMBAsgBSAANgIQIAANAQwDCyAGIAA2AgAgAEUNAQsgACAFNgIYAkAgCCgCECIGRQ0AIAAgBjYCECAGIAA2AhgLIAgoAhQiBkUNASAAIAY2AhQgBiAANgIYDAELQQBBACgCyK3AgABBfiAIKAIcd3E2AsitwIAACwJAAkAgAkEQSQ0AIAggA0EDcjYCBCAIIANqIgAgAkEBcjYCBCAAIAJqIAI2AgACQCACQYACSQ0AIAAgAhD1gICAAAwCCwJAAkBBACgCxK3AgAAiBkEBIAJBA3Z0IgdxDQBBACAGIAdyNgLErcCAACACQfgBcUG8q8CAAGoiAiEGDAELIAJB+AFxIgJBvKvAgABqIQYgAkHEq8CAAGooAgAhAgsgBiAANgIIIAIgADYCDCAAIAY2AgwgACACNgIIDAELIAggAiADaiIAQQNyNgIEIAggAGoiACAAKAIEQQFyNgIECyAIQQhqIgANAQsCQAJAAkACQAJAAkBBACgCzK3AgAAiACADTw0AAkBBACgC0K3AgAAiACADSw0AIAFBBGpB8K3AgAAgA0GvgARqQYCAfHEQh4GAgAACQCABKAIEIgYNAEEAIQAMCAsgASgCDCEFQQBBACgC3K3AgAAgASgCCCIJaiIANgLcrcCAAEEAIABBACgC4K3AgAAiAiAAIAJLGzYC4K3AgAACQAJAAkBBACgC2K3AgAAiAkUNAEGsq8CAACEAA0AgBiAAKAIAIgggACgCBCIHakYNAiAAKAIIIgANAAwDCwsCQAJAQQAoAuitwIAAIgBFDQAgBiAATw0BC0EAIAY2AuitwIAAC0EAQf8fNgLsrcCAAEEAIAU2ArirwIAAQQAgCTYCsKvAgABBACAGNgKsq8CAAEEAQbyrwIAANgLIq8CAAEEAQcSrwIAANgLQq8CAAEEAQbyrwIAANgLEq8CAAEEAQcyrwIAANgLYq8CAAEEAQcSrwIAANgLMq8CAAEEAQdSrwIAANgLgq8CAAEEAQcyrwIAANgLUq8CAAEEAQdyrwIAANgLoq8CAAEEAQdSrwIAANgLcq8CAAEEAQeSrwIAANgLwq8CAAEEAQdyrwIAANgLkq8CAAEEAQeyrwIAANgL4q8CAAEEAQeSrwIAANgLsq8CAAEEAQfSrwIAANgKArMCAAEEAQeyrwIAANgL0q8CAAEEAQfyrwIAANgKIrMCAAEEAQfSrwIAANgL8q8CAAEEAQfyrwIAANgKErMCAAEEAQYSswIAANgKQrMCAAEEAQYSswIAANgKMrMCAAEEAQYyswIAANgKYrMCAAEEAQYyswIAANgKUrMCAAEEAQZSswIAANgKgrMCAAEEAQZSswIAANgKcrMCAAEEAQZyswIAANgKorMCAAEEAQZyswIAANgKkrMCAAEEAQaSswIAANgKwrMCAAEEAQaSswIAANgKsrMCAAEEAQayswIAANgK4rMCAAEEAQayswIAANgK0rMCAAEEAQbSswIAANgLArMCAAEEAQbSswIAANgK8rMCAAEEAQbyswIAANgLIrMCAAEEAQcSswIAANgLQrMCAAEEAQbyswIAANgLErMCAAEEAQcyswIAANgLYrMCAAEEAQcSswIAANgLMrMCAAEEAQdSswIAANgLgrMCAAEEAQcyswIAANgLUrMCAAEEAQdyswIAANgLorMCAAEEAQdSswIAANgLcrMCAAEEAQeSswIAANgLwrMCAAEEAQdyswIAANgLkrMCAAEEAQeyswIAANgL4rMCAAEEAQeSswIAANgLsrMCAAEEAQfSswIAANgKArcCAAEEAQeyswIAANgL0rMCAAEEAQfyswIAANgKIrcCAAEEAQfSswIAANgL8rMCAAEEAQYStwIAANgKQrcCAAEEAQfyswIAANgKErcCAAEEAQYytwIAANgKYrcCAAEEAQYStwIAANgKMrcCAAEEAQZStwIAANgKgrcCAAEEAQYytwIAANgKUrcCAAEEAQZytwIAANgKorcCAAEEAQZStwIAANgKcrcCAAEEAQaStwIAANgKwrcCAAEEAQZytwIAANgKkrcCAAEEAQaytwIAANgK4rcCAAEEAQaStwIAANgKsrcCAAEEAQbStwIAANgLArcCAAEEAQaytwIAANgK0rcCAAEEAIAZBD2pBeHEiAEF4aiICNgLYrcCAAEEAQbStwIAANgK8rcCAAEEAIAYgAGsgCUFYaiIAakEIaiIINgLQrcCAACACIAhBAXI2AgQgBiAAakEoNgIEQQBBgICAATYC5K3AgAAMCAsgAiAGTw0AIAggAksNACAAKAIMIghBAXENACAIQQF2IAVGDQMLQQBBACgC6K3AgAAiACAGIAAgBkkbNgLorcCAACAGIAlqIQhBrKvAgAAhAAJAAkACQANAIAAoAgAiByAIRg0BIAAoAggiAA0ADAILCyAAKAIMIghBAXENACAIQQF2IAVGDQELQayrwIAAIQACQANAAkAgACgCACIIIAJLDQAgAiAIIAAoAgRqIghJDQILIAAoAgghAAwACwtBACAGQQ9qQXhxIgBBeGoiBzYC2K3AgABBACAGIABrIAlBWGoiAGpBCGoiBDYC0K3AgAAgByAEQQFyNgIEIAYgAGpBKDYCBEEAQYCAgAE2AuStwIAAIAIgCEFgakF4cUF4aiIAIAAgAkEQakkbIgdBGzYCBEEAKQKsq8CAACEKIAdBEGpBACkCtKvAgAA3AgAgB0EIaiIAIAo3AgBBACAFNgK4q8CAAEEAIAk2ArCrwIAAQQAgBjYCrKvAgABBACAANgK0q8CAACAHQRxqIQADQCAAQQc2AgAgAEEEaiIAIAhJDQALIAcgAkYNByAHIAcoAgRBfnE2AgQgAiAHIAJrIgBBAXI2AgQgByAANgIAAkAgAEGAAkkNACACIAAQ9YCAgAAMCAsCQAJAQQAoAsStwIAAIghBASAAQQN2dCIGcQ0AQQAgCCAGcjYCxK3AgAAgAEH4AXFBvKvAgABqIgAhCAwBCyAAQfgBcSIAQbyrwIAAaiEIIABBxKvAgABqKAIAIQALIAggAjYCCCAAIAI2AgwgAiAINgIMIAIgADYCCAwHCyAAIAY2AgAgACAAKAIEIAlqNgIEIAZBD2pBeHFBeGoiCCADQQNyNgIEIAdBD2pBeHFBeGoiAiAIIANqIgBrIQMgAkEAKALYrcCAAEYNAyACQQAoAtStwIAARg0EAkAgAigCBCIGQQNxQQFHDQAgAiAGQXhxIgYQ74CAgAAgBiADaiEDIAIgBmoiAigCBCEGCyACIAZBfnE2AgQgACADQQFyNgIEIAAgA2ogAzYCAAJAIANBgAJJDQAgACADEPWAgIAADAYLAkACQEEAKALErcCAACICQQEgA0EDdnQiBnENAEEAIAIgBnI2AsStwIAAIANB+AFxQbyrwIAAaiIDIQIMAQsgA0H4AXEiA0G8q8CAAGohAiADQcSrwIAAaigCACEDCyACIAA2AgggAyAANgIMIAAgAjYCDCAAIAM2AggMBQtBACAAIANrIgI2AtCtwIAAQQBBACgC2K3AgAAiACADaiIINgLYrcCAACAIIAJBAXI2AgQgACADQQNyNgIEIABBCGohAAwGC0EAKALUrcCAACECAkACQCAAIANrIghBD0sNAEEAQQA2AtStwIAAQQBBADYCzK3AgAAgAiAAQQNyNgIEIAIgAGoiACAAKAIEQQFyNgIEDAELQQAgCDYCzK3AgABBACACIANqIgY2AtStwIAAIAYgCEEBcjYCBCACIABqIAg2AgAgAiADQQNyNgIECyACQQhqIQAMBQsgACAHIAlqNgIEQQBBACgC2K3AgAAiAEEPakF4cSICQXhqIgg2AtitwIAAQQAgACACa0EAKALQrcCAACAJaiICakEIaiIGNgLQrcCAACAIIAZBAXI2AgQgACACakEoNgIEQQBBgICAATYC5K3AgAAMAwtBACAANgLYrcCAAEEAQQAoAtCtwIAAIANqIgM2AtCtwIAAIAAgA0EBcjYCBAwBC0EAIAA2AtStwIAAQQBBACgCzK3AgAAgA2oiAzYCzK3AgAAgACADQQFyNgIEIAAgA2ogAzYCAAsgCEEIaiEADAELQQAhAEEAKALQrcCAACICIANNDQBBACACIANrIgI2AtCtwIAAQQBBACgC2K3AgAAiACADaiIINgLYrcCAACAIIAJBAXI2AgQgACADQQNyNgIEIABBCGohAAsgAUEQaiSAgICAACAACwMAAAtwAQJ/AkACQCAAQXxqKAIAIgNBeHEiBEEEQQggA0EDcSIDGyABakkNAAJAIANFDQAgBCABQSdqSw0CCyAAEO2AgIAADwtBgKPAgABBLkGwo8CAABCNgYCAAAALQcCjwIAAQS5B8KPAgAAQjYGAgAAAC+YGAQR/IABBeGoiASAAQXxqKAIAIgJBeHEiAGohAwJAAkAgAkEBcQ0AIAJBAnFFDQEgASgCACICIABqIQACQCABIAJrIgFBACgC1K3AgABHDQAgAygCBEEDcUEDRw0BQQAgADYCzK3AgAAgAyADKAIEQX5xNgIEIAEgAEEBcjYCBCADIAA2AgAPCyABIAIQ74CAgAALAkACQAJAAkACQAJAAkACQCADKAIEIgJBAnENACADQQAoAtitwIAARg0CIANBACgC1K3AgABGDQMgAyACQXhxIgIQ74CAgAAgASACIABqIgBBAXI2AgQgASAAaiAANgIAIAFBACgC1K3AgABHDQFBACAANgLMrcCAAA8LIAMgAkF+cTYCBCABIABBAXI2AgQgASAAaiAANgIACyAAQYACSQ0EIAEgABD1gICAAEEAQQAoAuytwIAAQX9qIgE2AuytwIAAIAENBkEAKAK0q8CAACIADQJB/x8hAQwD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AhgLIAAoAhQiAUUNACACIAE2AhQgASACNgIYDwsPC0EAQQAoAsitwIAAQX4gACgCHHdxNgLIrcCAAAu0BAECfyAAIAFqIQICQAJAAkAgACgCBCIDQQFxDQAgA0ECcUUNASAAKAIAIgMgAWohAQJAIAAgA2siAEEAKALUrcCAAEcNACACKAIEQQNxQQNHDQFBACABNgLMrcCAACACIAIoAgRBfnE2AgQgACABQQFyNgIEIAIgATYCAA8LIAAgAxDvgICAAAsCQAJAAkAgAigCBCIDQQJxDQAgAkEAKALYrcCAAEYNAiACQQAoAtStwIAARg0EIAIgA0F4cSIDEO+AgIAAIAAgAyABaiIBQQFyNgIEIAAgAWogATYCACAAQQAoAtStwIAARw0BQQAgATYCzK3AgAAPCyACIANBfnE2AgQgACABQQFyNgIEIAAgAWogATYCAAsCQCABQYACSQ0AIAAgARD1gICAAA8LAkACQEEAKALErcCAACICQQEgAUEDdnQiA3ENAEEAIAIgA3I2AsStwIAAIAFB+AFxQbyrwIAAaiIBIQIMAQsgAUH4AXEiAUG8q8CAAGohAiABQcSrwIAAaigCACEBCyACIAA2AgggASAANgIMIAAgAjYCDCAAIAE2AggPC0EAIAA2AtitwIAAQQBBACgC0K3AgAAgAWoiATYC0K3AgAAgACABQQFyNgIEIABBACgC1K3AgABHDQBBAEEANgLMrcCAAEEAQQA2AtStwIAACw8LQQAgADYC1K3AgABBAEEAKALMrcCAACABaiIBNgLMrcCAACAAIAFBAXI2AgQgACABaiABNgIACzgCAX8BfiOAgICAAEEQayIBJICAgIAAIAApAgAhAiABIAA2AgwgASACNwIEIAFBBGoQ4oCAgAAAC00AAkACQCABQQlJDQAgASAAEOmAgIAAIQEMAQsgABDqgICAACEBCwJAIAFFDQAgAUF8ai0AAEEDcUUNACAARQ0AIAFBACAA/AsACyABCw0AIAEgABD0gICAAAALLwEBfyOAgICAAEEQayICJICAgIAAIAIgATYCDCACIAA2AgggAkEIahDggICAAAALzgIBBH9BACECAkAgAUEIdiIDRQ0AQR8hAiABQYCAgAhPDQAgAUEmIANnIgJrdkEBcSACQQF0ckE+cyECCyAAQgA3AhAgACACNgIcIAJBAnRBrKrAgABqIQMCQEEAKALIrcCAAEEBIAJ0IgRxDQAgAyAANgIAIAAgAzYCGCAAIAA2AgwgACAANgIIQQBBACgCyK3AgAAgBHI2AsitwIAADwsCQAJAAkAgAygCACIEKAIEQXhxIAFHDQAgBCECDAELIAFBAEEZIAJBAXZrIAJBH0YbdCEDA0AgBCADQR12QQRxaiIFKAIQIgJFDQIgA0EBdCEDIAIhBCACKAIEQXhxIAFHDQALCyACKAIIIgMgADYCDCACIAA2AgggAEEANgIYIAAgAjYCDCAAIAM2AggPCyAFQRBqIAA2AgAgACAENgIYIAAgADYCDCAAIAA2AggLXgECf0EAIQFBAEEAKAKoqsCAACICQQFqNgKoqsCAAAJAIAJBAEgNAEEBIQFBAC0A/KnAgAANAEEAIAA6APypwIAAQQBBACgC+KnAgABBAWo2AvipwIAAQQIhAQsgAQs8AQF/I4CAgIAAQRBrIgEkgICAgAAgAUGEgICAAK1CIIYgAUEPaq2ENwMAQc+BwIAAIAEgABCQgYCAAAALRAEBfyOAgICAAEEQayICJICAgIAAIAJBCGogAUG8pMCAAEELEJSBgIAAIAJBCGoQk4GAgAAhASACQRBqJICAgIAAIAELaAECfyOAgICAAEEQayIBJICAgIAAIAFBADoADxDagICAAAJAQQFBARDWgICAACICDQBBAUEBEIuBgIAAAAsgACABQQ9qrTcDACAAIAKtNwMIIAJBAUEBENeAgIAAIAFBEGokgICAgAALHgAgAEEAKQL4osCAADcCCCAAQQApAvCiwIAANwIACx4AIABBACkC6KLAgAA3AgggAEEAKQLgosCAADcCAAtEAAJAIAAoAgBBf0YNACABIAAoAgQgACgCCBCZgYCAAA8LIAEoAgAgASgCBCAAKAIMKAIAIgAoAgAgACgCBBCPgYCAAAsUACAAQaykwIAANgIEIAAgATYCAAsMACAAIAEpAgA3AwALVAECfyABKAIEIQIgASgCACEDENqAgIAAAkBBCEEEENaAgIAAIgENAEEEQQgQi4GAgAAACyABIAI2AgQgASADNgIAIABBrKTAgAA2AgQgACABNgIACxQAIAEgACgCACAAKAIEEJmBgIAAC54CAQZ/IAAoAgghAgJAAkAgAUGAAU8NAEEBIQMMAQsCQCABQYAQTw0AQQIhAwwBC0EDQQQgAUGAgARJGyEDCwJAIAMgACgCACACa00NACAAIAIgA0EBQQEQ3ICAgAALIAAoAgQgAmohBAJAAkAgAUGAAUkNACABQT9xQYB/ciEFIAFBBnYhBgJAIAFBgBBPDQAgBCAFOgABIAQgBkHAAXI6AAAMAgsgAUEMdiEHIAZBP3FBgH9yIQYCQCABQf//A0sNACAEIAU6AAIgBCAGOgABIAQgB0HgAXI6AAAMAgsgBCAFOgADIAQgBjoAAiAEIAdBP3FBgH9yOgABIAQgAUESdkFwcjoAAAwBCyAEIAE6AAALIAAgAyACajYCCEEAC14BAX8CQAJAAkAgAiAAKAIAIAAoAggiA2tNDQAgACADIAJBAUEBENyAgIAAIAAoAgghAwwBCyACRQ0BCyACRQ0AIAAoAgQgA2ogASAC/AoAAAsgACADIAJqNgIIQQALoQECAn8BfiOAgICAAEEgayICJICAgIAAAkAgASgCAEF/Rw0AIAEoAgwhAyACQQA2AhwgAkKAgICAEDcCFCACQRRqQZCiwIAAIAMoAgAiAygCACADKAIEEI+BgIAAGiACIAIoAhwiAzYCECACIAIpAhQiBDcDCCABIAM2AgggASAENwIACyAAQcikwIAANgIEIAAgATYCACACQSBqJICAgIAAC4UCAgJ/AX4jgICAgABBIGsiAiSAgICAAAJAIAEoAgBBf0cNACABKAIMIQMgAkEANgIYIAJCgICAgBA3AhAgAkEQakGQosCAACADKAIAIgMoAgAgAygCBBCPgYCAABogAiACKAIYIgM2AgggAiACKQIQIgQ3AwAgASADNgIIIAEgBDcCAAsgASgCCCEDIAFBADYCCCABKQIAIQQgAUKAgICAEDcCACACIAM2AhggAiAENwMQENqAgIAAAkBBDEEEENaAgIAAIgENAEEEQQwQi4GAgAAACyABIAIoAhg2AgggASACKQMQNwIAIABByKTAgAA2AgQgACABNgIAIAJBIGokgICAgAALCQAgAEEANgIACxQAIABBkKLAgAAgASACEI+BgIAAC8ABAQJ/AkACQCACRQ0AQQAtAPGtwIAAIQNBAEEBOgDxrcCAAEGArsCAACEEQYCAxIAAQYCuwIAATQ0AIAJBgIDEgABBgK7AgABrSw0AIANB/wFxDQBBgIDEgABBgK7AgABrIQIMAQtBACEEAkAgAkEQdiACQf//A3FBAEdqIgJAACIDQX9HDQBBACECDAELIAJBEHQiAkFwaiACIANBEHQiBEEAIAJrRhshAgsgAEEANgIIIAAgAjYCBCAAIAQ2AgALJgACQCABRQ0AQZClwIAAQTlBrKXAgAAQkIGAgAAACyAAQQA2AgALIwACQCABRQ0AIAIgAxCLgYCAAAALIAAgAzYCBCAAIAI2AgALHAACQCAARQ0AIAAgARCLgYCAAAALEIyBgIAAAAsNACABIAAQ84CAgAAACxcAQbylwIAAQSNB0KXAgAAQkIGAgAAACxUAIAAgAUEBdEEBciACEJCBgIAAAAsUACABIAAoAgAgACgCBBCYgYCAAAv0BAEIfyOAgICAAEEQayIEJICAgIAAAkACQAJAIANBAXENACACLQAAIgUNAUEAIQUMAgsgACACIANBAXYgASgCDBGCgICAAICAgIAAIQUMAQsgASgCDCEGQQAhBwNAIAJBAWohCAJAAkACQAJAAkAgBcBBf0oNACAFQf8BcSIJQYABRg0BIAlBwAFHDQMgBCABNgIEIAQgADYCACAEQqCAgIAGNwIIIAMgB0EDdGoiBSgCACAEIAUoAgQRg4CAgACAgICAAEUNAkEBIQUMBgsCQCAAIAggBUH/AXEiBSAGEYKAgIAAgICAgAANACAIIAVqIQIMBAtBASEFDAULAkAgACACQQNqIgUgAi8AASICIAYRgoCAgACAgICAAA0AIAUgAmohAgwDC0EBIQUMBAsgB0EBaiEHIAghAgwBC0GggICABiEKAkAgBUEBcUUNACACQQVqIQggAigAASEKC0EAIQkCQAJAIAVBAnENAEEAIQsgCCECDAELIAhBAmohAiAILwAAIQsLAkACQCAFQQRxDQAgAiEIDAELIAJBAmohCCACLwAAIQkLAkACQCAFQQhxDQAgCCECDAELIAhBAmohAiAILwAAIQcLAkAgBUEQcUUNACADIAtB//8DcUEDdGovAQQhCwsCQCAFQSBxRQ0AIAMgCUH//wNxQQN0ai8BBCEJCyAEIAk7AQ4gBCALOwEMIAQgCjYCCCAEIAE2AgQgBCAANgIAAkAgAyAHQQN0aiIFKAIAIAQgBSgCBBGDgICAAICAgIAARQ0AQQEhBQwDCyAHQQFqIQcLIAItAAAiBQ0AC0EAIQULIARBEGokgICAgAAgBQtHAQF/I4CAgIAAQSBrIgMkgICAgAAgAyABNgIQIAMgADYCDCADQQE7ARwgAyACNgIYIAMgA0EMajYCFCADQRRqEPGAgIAAAAvNAgIBfwF+I4CAgIAAQSBrIgQkgICAgAACQAJAAkAgACACSw0AIAEgAksNAUGUgICAAK1CIIYhBSAAIAFNDQIgBCAANgIIIAQgATYCDCAEIAUgBEEMaq2ENwMYIAQgBSAEQQhqrYQ3AxBBgIDAgAAgBEEQaiADEJCBgIAAAAsgBCAANgIIIAQgAjYCDCAEQZSAgIAArUIghiIFIARBDGqthDcDGCAEIAUgBEEIaq2ENwMQQd+AwIAAIARBEGogAxCQgYCAAAALIAQgATYCCCAEIAI2AgwgBEGUgICAAK1CIIYiBSAEQQxqrYQ3AxggBCAFIARBCGqthDcDEEGYgcCAACAEQRBqIAMQkIGAgAAACyAEIAE2AgggBCACNgIMIAQgBSAEQQxqrYQ3AxggBCAFIARBCGqthDcDEEGYgcCAACAEQRBqIAMQkIGAgAAAC18CAX8BfiOAgICAAEEgayIDJICAgIAAIAMgATYCDCADIAA2AgggA0GUgICAAK1CIIYiBCADQQhqrYQ3AxggAyAEIANBDGqthDcDEEGogMCAACADQRBqIAIQkIGAgAAAC4sBAQJ/IAAtAAQiASECAkAgAC0ABUUNAEEBIQICQCABQQFxDQACQCAAKAIAIgItAApBgAFxDQAgAigCAEHhpcCAAEECIAIoAgQoAgwRgoCAgACAgICAACECDAELIAIoAgBB4KXAgABBASACKAIEKAIMEYKAgIAAgICAgAAhAgsgACACOgAECyACQQFxCzUAIAEoAgAgAiADIAEoAgQoAgwRgoCAgACAgICAACEDIABBADoABSAAIAM6AAQgACABNgIAC5kGAgh/AX5BK0F/IAAoAggiBkGAgIABcSIHGyEIIAdBFXZBASABGyAFaiEJAkACQCAGQYCAgARxDQBBACECDAELAkACQCADQRBJDQAgAiADEJaBgIAAIQcMAQsCQCADDQBBACEHDAELIANBA3EhCkEAIQtBACEHAkAgA0EESQ0AIANBDHEhDEEAIQtBACEHA0AgByACIAtqIg0sAABBv39KaiANQQFqLAAAQb9/SmogDUECaiwAAEG/f0pqIA1BA2osAABBv39KaiEHIAwgC0EEaiILRw0ACyAKRQ0BCyACIAtqIQ0DQCAHIA0sAABBv39KaiEHIA1BAWohDSAKQX9qIgoNAAsLIAcgCWohCQsgCEEtIAEbIQwCQAJAIAkgAC8BDCIBTw0AAkACQAJAIAZBgICACHENACABIAlrIQhBACEHQQAhAQJAAkACQCAGQR12QQNxDgQCAAEAAgsgCCEBDAELIAhB/v8DcUEBdiEBCyAGQf///wBxIQkgACgCBCELIAAoAgAhCgNAIAdB//8DcSABQf//A3FPDQJBASENIAdBAWohByAKIAkgCygCEBGDgICAAICAgIAARQ0ADAULCyAAIAApAggiDqdBgICA/3lxQbCAgIACcjYCCEEBIQ0gACgCACIKIAAoAgQiCyAMIAIgAxCXgYCAAA0DQQAhByABIAlrQf//A3EhAgNAIAdB//8DcSACTw0CQQEhDSAHQQFqIQcgCkEwIAsoAhARg4CAgACAgICAAEUNAAwECwtBASENIAogCyAMIAIgAxCXgYCAAA0CIAogBCAFIAsoAgwRgoCAgACAgICAAA0CQQAhByAIIAFrQf//A3EhAANAIAdB//8DcSICIABJIQ0gAiAATw0DIAdBAWohByAKIAkgCygCEBGDgICAAICAgIAARQ0ADAMLC0EBIQ0gCiAEIAUgCygCDBGCgICAAICAgIAADQEgACAONwIIQQAPC0EBIQ0gACgCACIHIAAoAgQiCiAMIAIgAxCXgYCAAA0AIAcgBCAFIAooAgwRgoCAgACAgICAACENCyANC+sGAQh/AkACQCABIABBA2pBfHEiAiAAayIDSQ0AIAEgA2siBEECdiIFRQ0AIARBA3EhBkEAIQdBACEBAkAgAiAARg0AQQAhCEEAIQECQCAAIAJrIglBfEsNAEEAIQhBACEBA0AgASAAIAhqIgIsAABBv39KaiACQQFqLAAAQb9/SmogAkECaiwAAEG/f0pqIAJBA2osAABBv39KaiEBIAhBBGoiCA0ACwsgACAIaiECA0AgASACLAAAQb9/SmohASACQQFqIQIgCUEBaiIJDQALCyAAIANqIQkCQCAGRQ0AIAkgBEH8////B3FqIgIsAABBv39KIQcgBkEBRg0AIAcgAiwAAUG/f0pqIQcgBkECRg0AIAcgAiwAAkG/f0pqIQcLIAcgAWohCANAIAkhAyAFRQ0CIAVBwAEgBUHAAUkbIgdBA3EhBgJAAkAgB0ECdCIEQfAHcSIBDQBBACECDAELIAMgAWohAEEAIQIgAyEBA0AgAUEMaigCACIJQX9zQQd2IAlBBnZyQYGChAhxIAFBCGooAgAiCUF/c0EHdiAJQQZ2ckGBgoQIcSABQQRqKAIAIglBf3NBB3YgCUEGdnJBgYKECHEgASgCACIJQX9zQQd2IAlBBnZyQYGChAhxIAJqampqIQIgAUEQaiIBIABHDQALCyAFIAdrIQUgAyAEaiEJIAJBCHZB/4H8B3EgAkH/gfwHcWpBgYAEbEEQdiAIaiEIIAZFDQALIAMgB0H8AXFBAnRqIgIoAgAiAUF/c0EHdiABQQZ2ckGBgoQIcSEBAkAgBkEBRg0AIAIoAgQiCUF/c0EHdiAJQQZ2ckGBgoQIcSABaiEBIAZBAkYNACACKAIIIgJBf3NBB3YgAkEGdnJBgYKECHEgAWohAQsgAUEIdkH/gRxxIAFB/4H8B3FqQYGABGxBEHYgCGohCAwBCwJAIAENAEEADwsgAUEDcSECQQAhCUEAIQgCQCABQQRJDQAgAUF8cSEFQQAhCEEAIQkDQCAIIAAgCWoiASwAAEG/f0pqIAFBAWosAABBv39KaiABQQJqLAAAQb9/SmogAUEDaiwAAEG/f0pqIQggBSAJQQRqIglHDQALIAJFDQELIAAgCWohAQNAIAggASwAAEG/f0pqIQggAUEBaiEBIAJBf2oiAg0ACwsgCAtGAAJAIAJBf0YNACAAIAIgASgCEBGDgICAAICAgIAARQ0AQQEPCwJAIAMNAEEADwsgACADIAQgASgCDBGCgICAAICAgIAAC54FAQd/AkACQCAAKAIIIgNBgICAwAFxRQ0AAkACQAJAAkACQCADQYCAgIABcUUNACAALwEOIgQNAUEAIQIMAgsCQCACQRBJDQAgASACEJaBgIAAIQUMBAsCQCACDQBBACEFDAQLIAJBA3EhBkEAIQdBACEFAkAgAkEESQ0AIAJBDHEhBEEAIQVBACEHA0AgBSABIAdqIggsAABBv39KaiAIQQFqLAAAQb9/SmogCEECaiwAAEG/f0pqIAhBA2osAABBv39KaiEFIAQgB0EEaiIHRw0ACyAGRQ0ECyABIAdqIQgDQCAFIAgsAABBv39KaiEFIAhBAWohCCAGQX9qIgYNAAwECwsgASACaiEHQQAhAiABIQggBCEGA0AgCCIFIAdGDQICQAJAIAUsAAAiCEF/TA0AIAVBAWohCAwBCwJAIAhBYE8NACAFQQJqIQgMAQsgBUEEQQMgCEFvSxtqIQgLIAggBWsgAmohAiAGQX9qIgYNAAsLQQAhBgsgBCAGayEFCyAFIAAvAQwiCE8NACAIIAVrIQlBACEFQQAhBAJAAkACQCADQR12QQNxDgQCAAECAgsgCSEEDAELIAlB/v8DcUEBdiEECyADQf///wBxIQcgACgCBCEGIAAoAgAhAAJAA0AgBUH//wNxIARB//8DcU8NAUEBIQggBUEBaiEFIAAgByAGKAIQEYOAgIAAgICAgAANAwwACwtBASEIIAAgASACIAYoAgwRgoCAgACAgICAAA0BQQAhBSAJIARrQf//A3EhAgNAIAVB//8DcSIEIAJJIQggBCACTw0CIAVBAWohBSAAIAcgBigCEBGDgICAAICAgIAADQIMAAsLIAAoAgAgASACIAAoAgQoAgwRgoCAgACAgICAACEICyAICx4AIAAoAgAgASACIAAoAgQoAgwRgoCAgACAgICAAAu/AgEHfyOAgICAAEEQayICJICAgIAAQQohAyAAKAIAIgQhBQJAIARB6AdJDQBBCiEDIAQhBQNAIAJBBmogA2oiBkF8aiAFIgAgAEGQzgBuIgVBkM4AbGsiB0H//wNxQeQAbiIIQQF0LwDjpcCAADsAACAGQX5qIAcgCEHkAGxrQf//A3FBAXQvAOOlwIAAOwAAIANBfGohAyAAQf+s4gRLDQALCwJAAkAgBUEJSw0AIAUhAAwBCyACQQZqIANBfmoiA2ogBSAFQf//A3FB5ABuIgBB5ABsa0H//wNxQQF0LwDjpcCAADsAAAsCQAJAIARFDQAgAEUNAQsgAkEGaiADQX9qIgNqIABBAXQtAOSlwIAAOgAACyABQQFBAUEAIAJBBmogA2pBCiADaxCVgYCAACEDIAJBEGokgICAgAAgAws8AQF/I4CAgIAAQRBrIgEkgICAgAAgAUGVgICAAK1CIIYgAUEPaq2ENwMAQZiCwIAAIAEgABCQgYCAAAALEgAgAUH8qMCAAEEYEJiBgIAACzwBAX8jgICAgABBEGsiASSAgICAACABQZaAgIAArUIghiABQQ9qrYQ3AwBBmILAgAAgASAAEJCBgIAAAAsSACABQdyowIAAQSAQmIGAgAALSgEBfyOAgICAAEEQayIDJICAgIAAIAMgATYCBCADIAA2AgAgA0GXgICAAK1CIIYgA62ENwMIQZiCwIAAIANBCGogAhCQgYCAAAALEwBBq6fAgABBMyAAEJCBgIAAAAsUAEHEp8CAAEHzACAAEJCBgIAAAAsYAEH9p8CAAEGZAUHMqMCAABCQgYCAAAALSgEDf0EAIQMCQCACRQ0AAkADQCAALQAAIgQgAS0AACIFRw0BIABBAWohACABQQFqIQEgAkF/aiICRQ0CDAALCyAEIAVrIQMLIAMLbgEGfiAAIANC/////w+DIgUgAUL/////D4MiBn4iByADQiCIIgggBn4iBiAFIAFCIIgiCX58IgVCIIZ8Igo3AwAgACAIIAl+IAUgBlStQiCGIAVCIIiEfCAKIAdUrXwgBCABfiADIAJ+fHw3AwgLuggEAX8BfgN/BH4jgICAgABBsAFrIgUkgICAgABCACEGAkACQAJAAkACQAJAAkACQCAEeSADeULAAHwgBEIAUhunIgcgAnkgAXlCwAB8IAJCAFIbpyIITQ0AIAhBP0sNASAHQd8ASw0CIAcgCGtBIEkNAyAFQaABaiADIARB4AAgB2siCRCpgYCAACAFNQKgAUIBfCEKQgAhC0IAIQYMBAsgASADVCIIIAIgBFQgAiAEURtFDQVCACEMDAYLIAEgASADgCIMIAN+fSEBQgAhBkIAIQIMBQsgAiACIANC/////w+DIgSAIgYgA359QiCGIAFCIIgiDIQgBIAiAkIghiAMIAIgA359QiCGIAFC/////w+DhCIBIASAIgOEIQwgASADIAR+fSEBIAJCIIggBoQhBkIAIQIMBAsgBUEwaiABIAJBwAAgCGsiCBCpgYCAACAFQSBqIAMgBCAIEKmBgIAAQgAhBiAFIANCACAFKQMwIAUpAyCAIgxCABCkgYCAACAFQRBqIARCACAMQgAQpIGAgAAgBSkDACEKAkAgBSkDGCAFKQMIIg0gBSkDEHwiCyANVK18QgBSDQAgASAKVCIIIAIgC1QgAiALURtFDQILIAQgAnwgAyABfCIBIANUrXwgC30gASAKVK19IQIgDEJ/fCEMIAEgCn0hAQwDCwJAAkADQCAFQZABaiABIAJBwAAgCGsiCBCpgYCAACAFKQOQASEMAkAgCCAJTw0AIAVB0ABqIAMgBCAIEKmBgIAAIAVBwABqIAMgBCAMIAUpA1CAIg1CABCkgYCAAAJAIAEgBSkDQCIKVCIIIAIgBSkDSCIMVCACIAxRGw0AIAIgDH0gCK19IQIgASAKfSEBIAYgCyANfCIMIAtUrXwhBgwHCyACIAR8IAEgA3wiBCABVK18IAx9IAQgClStfSECIAQgCn0hASAGIA0gC3xCf3wiDCALVK18IQYMBgsgBUGAAWogDCAKgCIMQgAgCCAJayIIEKuBgIAAIAVB8ABqIAMgBCAMQgAQpIGAgAAgBUHgAGogBSkDcCAFKQN4IAgQq4GAgAAgBSkDiAEgBnwgBSkDgAEiBiALfCILIAZUrXwhBgJAIAcgAiAFKQNofSABIAUpA2AiDFStfSICeSABIAx9IgF5QsAAfCACQgBSG6ciCE0NACAIQT9LDQIMAQsLIAEgA1QiCCACIARUIAIgBFEbRQ0BIAshDAwECyABIAEgA4AiAiADfn0hASAGIAsgAnwiDCALVK18IQZCACECDAMLIAIgBH0gCK19IQIgASADfSEBIAYgC0IBfCIMUK18IQYMAgsgAiALfSAIrX0hAiABIAp9IQFCACEGDAELIAIgBH0gCK19IQIgASADfSEBQgEhDAsgACABNwMQIAAgDDcDACAAIAI3AxggACAGNwMIIAVBsAFqJICAgIAAC0gBAX8jgICAgABBIGsiBSSAgICAACAFIAEgAiADIAQQpYGAgAAgBSkDECEEIAAgBSkDGDcDCCAAIAQ3AwAgBUEgaiSAgICAAAuHBQQBfwF+An8DfCOAgICAAEEQayEBIAC9IgJCP4inIQMCQAJAAkACQAJAAkACQAJAIAJCIIinQf////8HcSIEQavGmIQESQ0AAkAgACAAYQ0AIAAPCyAARO85+v5CLoZAZA0CIABE0rx63SsjhsBjRQ0BIAFEAAAAAAAAoLYgAKO2OAIEIAEqAgQaRAAAAAAAAAAAIQUgAERRMC3VEEmHwGNFDQEMBwsCQCAEQcLc2P4DSw0AIARBgIDA8QNNDQNEAAAAAAAAAAAhBkEAIQQgACEFDAYLIARBscXC/wNNDQMLIABE/oIrZUcV9z+iIANBA3QrA5ipwIAAoPwCIQQMAwsgAEQAAAAAAADgf6IPCyABIABEAAAAAAAA4H+gOQMIIAErAwgaIABEAAAAAAAA8D+gDwsgA0EBcyADayEECyAAIAS3IgVEAADg/kIu5r+ioCIAIAVEdjx5Ne856j2iIgahIQULIAAgBSAFIAUgBaIiByAHIAcgByAHRNCkvnJpN2Y+okTxa9LFQb27vqCiRCzeJa9qVhE/oKJEk72+FmzBZr+gokQ+VVVVVVXFP6CioSIHokQAAAAAAAAAQCAHoaMgBqGgRAAAAAAAAPA/oCEFIARFDQACQAJAAkACQCAEQf8HSg0AIARBgnhODQMgBUQAAAAAAABgA6IhBSAEQbhwTQ0BIARByQdqIQQMAwsgBUQAAAAAAADgf6IhBSAEQf4PSw0BIARBgXhqIQQMAgsgBUQAAAAAAABgA6IhBSAEQfBoIARB8GhLG0GSD2ohBAwBCyAFRAAAAAAAAOB/oiEFIARB/RcgBEH9F0kbQYJwaiEECyAFIARB/wdqrUI0hr+iIQULIAULCgAgABCngYCAAAtOAQF+AkACQCADQcAAcQ0AIANFDQEgAkEAIANrrYYgASADrSIEiIQhASACIASIIQIMAQsgAiADrYghAUIAIQILIAAgATcDACAAIAI3AwgLSAEBfyOAgICAAEEgayIFJICAgIAAIAUgASACIAMgBBClgYCAACAFKQMAIQQgACAFKQMINwMIIAAgBDcDACAFQSBqJICAgIAAC04BAX4CQAJAIANBwABxDQAgA0UNASACIAOtIgSGIAFBACADa62IhCECIAEgBIYhAQwBCyABIAOthiECQgAhAQsgACABNwMAIAAgAjcDCAvpBAQBfwF+An8EfiOAgICAAEGQAWsiAySAgICAAAJAIAJCgICAgICAgIDAAFoNACAAIAJCAYZaDQACQAJAIAIgAkJ/fCIEg1ANACACIAJ5pyIFQX5qIgatIgeGIghCgICAgICAgIAgWA0CIAhCgICAgICAgIDAAFoNAiAAIAhCAYYiCVoNAiADQYABakIAQoCAgICAgICAgH8gCX0iAiAJQgAQqoGAgAAgA0HwAGogAykDgAEiBCADKQOIASIKIAlCABCkgYCAACADQeAAaiAEIApCAYQgAEIBhkIAEKSBgIAAIAIgAykDeH0gAykDcCICQgBSrX0hBEIAIAJ9IQogAykDaCECIAMpA2AhAAJAIAYgAWoiBkE+TQ0AAkAgASAFakG/f2oiAUE/bkEBcQ0AIANB0ABqIAogBCACQgAQpIGAgAAgBkFBaiEGIAMpA1ggAEIBiHwhAiADKQNQIQALIAFBP0kNAANAIANBwABqIAogBCACQgAQpIGAgAAgA0EwaiAKIAQgAEIBiCADKQNIfEIAEKSBgIAAIAMpAzggAykDQEIBiHwhAiADKQMwIQAgBkGCf2oiBkE+Sw0ACwsgA0EgaiAAIAIgBhCrgYCAACADQRBqIAogBCACIAZBP3OtiEIAEKSBgIAAIAMgAykDGCADKQMoQv///////////wCDfCADKQMQIgIgAykDIEJ+g3wgAlStfEICfEIAIAlCABCkgYCAACADKQMIIgJCACAIIAggAlYbfSAHiCECDAELQgAhAiABQcAATw0AIAQgACABrYaDIQILIANBkAFqJICAgIAAIAIPCwAL7QQDAX8HfgR/I4CAgIAAQSBrIgIkgICAgAACQAJAAkACQAJAIAC9IgNCgICAgICAgPj/AINCgICAgICAgPj/AFENAEIAIAG9IgR9QoCAgICAgID4/wCDUA0AIANC////////////AIMiBSAEQv///////////wCDIgZUDQQCQCAFQgAgBUKAgICAgICAeHwiBCAEIAVWGyIHQoCAgICAgID4/wCDfSIFIAZCACAGQoCAgICAgIB4fCIEIAQgBlYbIghCgICAgICAgPj/AIMiCX0iBEIBhlQNACAGIAlRDQIgBSAEgiEFCwJAIAdCNIgiBqciCiAIQjSIIgenIgtrIgxBH0sNAAJAIAYgB1ENACAMQQNxIQ0CQCALIAprQXxLDQAgDEEccSEMA0AgBUIAIAQgBSAEVBt9QgGGIgVCACAEIAUgBFQbfUIBhiIFQgAgBCAFIARUG31CAYYiBUIAIAQgBSAEVBt9QgGGIQUgDEF8aiIMDQALIA1FDQELQQAgDWshDANAIAVCACAEIAUgBFQbfUIBhiEFIAxBAWoiDA0ACwsgBUIAIAQgBSAEVBt9IQQMBAsgDEHAAE8NAiACQRBqIAVCACAMEKuBgIAAIAQgAikDGCIGWA0CIAIgAikDECAGIARCABCmgYCAACACKQMAIQQMAwsgACABoiIAIACjIQAMAwsACyAFIAwgBBCsgYCAACEECyADQoCAgICAgICAgH+DIQUCQCAEUA0AIAtBNCAEeadBP3NrIgwgCyAMIAtJGyIMa61CNIYgBXwgBCAMrYZ8vyEADAELIAW/IQALIAJBIGokgICAgAAgAAsMACAAIAEQrYGAgAALC9opAgBBgIDAAAuoKRZzbGljZSBpbmRleCBzdGFydHMgYXQgwA0gYnV0IGVuZHMgYXQgwAAgaW5kZXggb3V0IG9mIGJvdW5kczogdGhlIGxlbiBpcyDAEiBidXQgdGhlIGluZGV4IGlzIMAAEnJhbmdlIHN0YXJ0IGluZGV4IMAiIG91dCBvZiByYW5nZSBmb3Igc2xpY2Ugb2YgbGVuZ3RoIMAAEHJhbmdlIGVuZCBpbmRleCDAIiBvdXQgb2YgcmFuZ2UgZm9yIHNsaWNlIG9mIGxlbmd0aCDAAEhjYW5ub3QgYWNjZXNzIGEgVGhyZWFkIExvY2FsIFN0b3JhZ2UgdmFsdWUgZHVyaW5nIG9yIGFmdGVyIGRlc3RydWN0aW9uOiDAAC9ydXN0L2RlcHMvaGFzaGJyb3duLTAuMTcuMS9zcmMvcmF3LnJzAHNoYXJlZC8uLi9zZGsvcnVzdC9zcmMvcmVyYW5rL2NvbnRleHQucnMAL3J1c3RjLzg4ZDllMTJhZTE3OGZhYjBmYjVjYzA1MGE5NGRhODU2ODVkNDQ5ZWEvbGlicmFyeS9jb3JlL3NyYy9zbGljZS9zb3J0L3NoYXJlZC9zbWFsbHNvcnQucnMAL1VzZXJzL2lrYWxlaW8vLnJ1c3R1cC90b29sY2hhaW5zL3N0YWJsZS1hYXJjaDY0LWFwcGxlLWRhcndpbi9saWIvcnVzdGxpYi9zcmMvcnVzdC9saWJyYXJ5L3N0ZC9zcmMvc3lzL3RocmVhZF9sb2NhbC9ub190aHJlYWRzLnJzAC9ydXN0Yy84OGQ5ZTEyYWUxNzhmYWIwZmI1Y2MwNTBhOTRkYTg1Njg1ZDQ0OWVhL2xpYnJhcnkvc3RkL3NyYy9zeXMvc3luYy9yd2xvY2svbm9fdGhyZWFkcy5ycwAvVXNlcnMvaWthbGVpby8ucnVzdHVwL3Rvb2xjaGFpbnMvc3RhYmxlLWFhcmNoNjQtYXBwbGUtZGFyd2luL2xpYi9ydXN0bGliL3NyYy9ydXN0L2xpYnJhcnkvY29yZS9zcmMvc2xpY2UvaXRlci5ycwBzaGFyZWQvLi4vc2RrL3J1c3Qvc3JjL3JlcmFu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";

// shared/rerank.ts
var instance;
function kernel() {
  if (!instance) {
    const bytes = Uint8Array.from(atob(rerank_wasm_default), (c) => c.charCodeAt(0));
    instance = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  }
  return instance;
}
function packGroup(answers) {
  return answers.flatMap((values) => [values.length, ...values]);
}
function rerank(scores, answers, references, version) {
  if (answers.length !== 3 || answers.some((x) => x.length < 80))
    return scores;
  const top = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]).slice(0, 4);
  const query = packGroup(answers);
  const size = 1 + top.reduce((n, i) => n + references[i].length, 0) + query.length;
  const api = kernel();
  const offset = api.allocate(size);
  const input = new Uint32Array(api.memory.buffer, offset, size);
  input[0] = top.length;
  let pos = 1;
  for (const i of top) {
    input.set(references[i], pos);
    pos += references[i].length;
  }
  input.set(query, pos);
  const output = version === 2 ? api.adjust_v2() : api.adjust();
  if (!output)
    throw new Error("Invalid reference groups for shortlist ranking.");
  const delta = new Float64Array(api.memory.buffer, output, top.length);
  const ranking = scores.slice();
  top.forEach((i, j) => {
    ranking[i] += delta[j];
  });
  if (!ranking.every(Number.isFinite))
    throw new Error("Invalid shortlist ranking.");
  return ranking;
}

// shared/positional.ts
var POSITIONAL_WEIGHTS = [0.6, 0.15, 0.125, 0.125];
var CENTRES = Array.from({ length: 24 }, (_, i) => 1 + i * 354 / 23);
var LAGS = [1, 2, 3, 5, 8, 13, 21, 34];
var mean = (values) => values.reduce((sum, x) => sum + x, 0) / values.length;
var fraction = (length, test) => {
  let hits = 0;
  for (let i = 0;i < length; i++)
    if (test(i))
      hits++;
  return hits / length;
};
function positionKernel(x) {
  const n = x.length, out = Array(34 * 3).fill(0);
  x.forEach((value, position) => {
    const t = (position + 0.5) * 2 / n - 1, basis = [t, 0.5 * (3 * t * t - 1), 0.5 * (5 * t ** 3 - 3 * t)];
    const features = [
      ...CENTRES.map((centre) => Math.exp(-0.5 * ((value - centre) / 20) ** 2)),
      ...Array.from({ length: 10 }, (_, digit) => digit === value % 10 ? 1 : 0)
    ];
    features.forEach((weight, k) => basis.forEach((b, j) => {
      out[k * 3 + j] += weight * b / n;
    }));
  });
  return out;
}
function centredTransitions(symbols, bins) {
  const joint = Array(bins * bins).fill(0.5), total = symbols.length - 1 + 0.5 * bins * bins;
  for (let i = 1;i < symbols.length; i++)
    joint[symbols[i - 1] * bins + symbols[i]] += 1;
  for (let i = 0;i < joint.length; i++)
    joint[i] /= total;
  const rows = Array.from({ length: bins }, (_, a) => joint.slice(a * bins, a * bins + bins).reduce((s, v) => s + v, 0));
  const columns = Array.from({ length: bins }, (_, b) => rows.reduce((s, _, a) => s + joint[a * bins + b], 0));
  return joint.map((value, i) => value - rows[Math.floor(i / bins)] * columns[i % bins]);
}
function sequenceFeatures(x) {
  const n = x.length, m = mean(x), sd = Math.max(Math.sqrt(mean(x.map((v) => (v - m) ** 2))), 1);
  const s = x.map((v) => (v - m) / sd), out = [];
  for (const lag of LAGS) {
    const count = n - lag, d = Array.from({ length: count }, (_, i) => x[i + lag] - x[i]);
    out.push(mean(d.map((_, i) => s[i + lag] * s[i])), mean(d.map(Math.abs)) / 355, fraction(count, (i) => d[i] > 0), fraction(count, (i) => d[i] === 0), fraction(count, (i) => Math.abs(d[i]) <= 5), fraction(count, (i) => Math.abs(d[i]) <= 20));
  }
  out.push(...centredTransitions(x.map((v) => Math.min(7, Math.floor((v - 1) * 8 / 355))), 8));
  out.push(...centredTransitions(x.map((v) => v % 10), 10));
  const difference = Array.from({ length: n - 1 }, (_, i) => x[i + 1] - x[i]);
  const zStep = Array.from({ length: n - 1 }, (_, i) => Math.abs(s[i + 1] - s[i]));
  out.push(fraction(n - 2, (i) => Math.sign(difference[i + 1]) === Math.sign(difference[i])), fraction(n - 2, (i) => difference[i + 1] === difference[i]), fraction(n - 1, (i) => x[i] % 10 === x[i + 1] % 10), fraction(n - 1, (i) => zStep[i] > 1), fraction(n - 1, (i) => zStep[i] > 2));
  const buckets = x.map((v) => Math.min(15, Math.floor((v - 1) * 16 / 355)));
  for (const width of [4, 8, 16]) {
    let sum = 0;
    for (let i = 0;i + width <= n; i++)
      sum += new Set(buckets.slice(i, i + width)).size / width;
    out.push(sum / (n - width + 1));
  }
  return out;
}
function positionalFeatures(numbers) {
  return [hellingerFeature(countNumbers(numbers)), orderedBlockFeature(numbers), positionKernel(numbers), sequenceFeatures(numbers)];
}
function positionalDecision(numbers, head) {
  const parts = positionalFeatures(numbers);
  const x = parts.flatMap((block, j) => {
    const p = head.params[j], scaled = block.map((v, i) => (v - p.mean[i]) / p.scale[i]);
    const length = Math.max(Math.sqrt(scaled.reduce((sum, v) => sum + v * v, 0)), 0.000000000001);
    return scaled.map((v) => v / length * Math.sqrt(POSITIONAL_WEIGHTS[j]));
  });
  return head.weights.map((row, k) => row.reduce((sum, w, i) => sum + w * x[i], head.bias[k]));
}

// shared/shared-detector.ts
var dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
var mean2 = (a) => a.reduce((sum, x) => sum + x, 0) / a.length;
var norm = (a) => {
  const n = Math.max(Math.sqrt(dot(a, a)), 0.000000000001);
  return a.map((x) => x / n);
};
var z = (a) => {
  const m = mean2(a), s = Math.max(Math.sqrt(mean2(a.map((x) => (x - m) ** 2))), 0.000000000001);
  return a.map((x) => (x - m) / s);
};
var columnMean = (a) => a[0].map((_, i) => mean2(a.map((r) => r[i])));
var median = (a) => {
  const v = [...a].sort((x, y) => x - y), i = Math.floor(v.length / 2);
  return v.length % 2 ? v[i] : (v[i - 1] + v[i]) / 2;
};
var blocks = (n) => [hellingerFeature(countNumbers(n)), orderedBlockFeature(n)];
var transform = (b, p) => b.flatMap((v, j) => norm(v.map((x, i) => (x - p[j].mean[i]) / p[j].scale[i])).map((x) => x * Math.sqrt(j === 0 ? 0.75 : 0.25)));
var centered = (v, p) => v.map((x, i) => (x - p.feature_mean[i]) / p.feature_scale[i]);
var subtract = (v, b) => {
  const coefficients = b.map((row) => dot(v, row));
  return v.map((x, i) => x - b.reduce((sum, row, j) => sum + coefficients[j] * row[i], 0));
};
var referenceNorms = new WeakMap;
function nearest(x, references) {
  let norms = referenceNorms.get(references);
  if (!norms) {
    norms = references.map((r) => dot(r, r));
    referenceNorms.set(references, norms);
  }
  const xx = dot(x, x);
  return mean2(references.map((r, i) => Math.max(0, xx + norms[i] - 2 * dot(x, r))).sort((a, b) => a - b).slice(0, 7));
}
function baseline(b, bank) {
  const { hellinger: h, ordered_blocks: o } = bank;
  const hUnit = norm(subtract(centered(b[0], h), h.nuisance_basis));
  const marginal = h.centroids.map((row) => dot(hUnit, row));
  const oCentered = centered(b[1], o), raw = norm(oCentered), projected = norm(subtract(oCentered, o.nuisance_basis));
  const templates = o.centroids.map((_, i) => Math.max(...o.environment_centroids.map((rows) => dot(raw, rows[i]))));
  const nuisance = o.centroids.map((row) => dot(projected, row));
  const tz = z(templates), nz = z(nuisance), ordered = z(tz.map((v, i) => 0.5 * v + 0.5 * nz[i])), mz = z(marginal);
  return mz.map((v, i) => 0.5 * v + 0.5 * ordered[i]);
}
function supportsSharedDetector(bank, artifact) {
  return artifact.schema === "shared-detector-v2" && bank.built_at === artifact.bank_built_at && bank.models.length === artifact.model_ids.length && bank.models.every((m, i) => m.id === artifact.model_ids[i] && m.response_count === artifact.response_counts[i]);
}
function rankingTemperature(artifact) {
  const head = artifact.calibration;
  if (!artifact.rerank)
    return head?.tau;
  return artifact.rerank_version === 2 ? head?.transition_tau : head?.rerank_tau;
}
function calibrateRanking(ranking, artifact) {
  const head = artifact.calibration, binding = head?.binding;
  const tau = rankingTemperature(artifact);
  if (tau === undefined || !head || !binding || head.schema !== "shared-confidence-v2" || head.method !== "ranking-temperature" || !Number.isFinite(tau) || tau < 0.001 || tau > 1000 || binding.base_sha256 !== artifact.base_sha256 || binding.reference_sha256 !== artifact.source_reference_sha256 || binding.model_ids.length !== ranking.length || ranking.length !== artifact.model_ids.length || !ranking.every(Number.isFinite) || !binding.model_ids.every((id, i) => id === artifact.model_ids[i]))
    return null;
  const logits = ranking.map((score) => tau * score);
  const maximum = Math.max(...logits), weights = logits.map((value) => Math.exp(value - maximum)), sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((value) => value / sum);
}
function rankSharedNumbers(numbers, artifact) {
  const scores = baseRanking(numbers, artifact.ranker);
  return artifact.rerank ? rerank(scores, numbers, artifact.rerank, artifact.rerank_version ?? 1) : scores;
}
function baseRanking(numbers, a) {
  const full = numbers.map(blocks);
  const ax = full.map((b) => transform(b, a.full_params));
  const lda = numbers.map((n) => {
    const x = transform(blocks(n.slice(0, 128)), a.head_params);
    return z(a.lda_weights.map((row, i) => dot(row, x) + a.lda_bias[i]));
  });
  const l = z(columnMean(lda)), near = z(a.references.map((ref) => median(ax.map((x) => -nearest(x, ref)))));
  const base = z(columnMean(full.map((b) => baseline(b, a.bank))));
  const frequency = z(l.map((x, i) => 0.5 * x + 0.25 * near[i] + 0.25 * base[i]));
  const positional = z(columnMean(numbers.map((n) => z(positionalDecision(n, a.positional)))));
  const ranking = frequency.map((x, i) => a.blend.frequency * x + a.blend.positional * positional[i]);
  if (!ranking.every(Number.isFinite))
    throw new Error("排名计算产生无效数值，请刷新后重试");
  return ranking;
}
var SEQUENCE_LIMITS = { autocorrelation: -0.23, small_step_share: 0.05, nearby_pair_share: 0.07, rerank_nearby_share: 0.08 };
function nearbyPairShare(numbers) {
  let close = 0, pairs = 0;
  for (let lag = 1;lag <= 3; lag++) {
    for (let i = lag;i < numbers.length; i++) {
      if (Math.abs(numbers[i] - numbers[i - lag]) <= 20)
        close++;
      pairs++;
    }
  }
  return close / pairs;
}
function sequenceShape(numbers, hasRerank) {
  const shapes = numbers.map((n) => {
    const m = mean2(n), variance = mean2(n.map((x) => (x - m) ** 2)), steps = n.slice(1).map((x, i) => x - n[i]);
    return {
      autocorrelation: variance ? mean2(steps.map((_, i) => (n[i + 1] - m) * (n[i] - m))) / variance : 1,
      small_step_share: mean2(steps.map((d) => Math.abs(d) <= 20 ? 1 : 0))
    };
  });
  const autocorrelation = median(shapes.map((s) => s.autocorrelation)), small_step_share = median(shapes.map((s) => s.small_step_share));
  return {
    autocorrelation,
    small_step_share,
    model_like: autocorrelation <= SEQUENCE_LIMITS.autocorrelation || small_step_share <= SEQUENCE_LIMITS.small_step_share || median(numbers.map(nearbyPairShare)) <= (hasRerank ? SEQUENCE_LIMITS.rerank_nearby_share : SEQUENCE_LIMITS.nearby_pair_share)
  };
}
function analyzeSharedOutputs(outputs, bank, artifact, options = {}) {
  if (!supportsSharedDetector(bank, artifact))
    throw new Error("The reference bank does not match the detector. Run fpd retrain --data-dir DIR for this bank.");
  const parsed = outputs.map((o) => parseNumbers(o.text));
  const diagnostics = outputs.map((o, index) => {
    const minimum = Math.max(80, Math.ceil((o.expected_count || 0) * 0.55));
    const raw = Array.from(o.text.matchAll(/-?\d+/g), (m) => Number(m[0]));
    return {
      index,
      parsed_numbers: parsed[index].length,
      minimum_numbers: minimum,
      accepted: parsed[index].length >= minimum,
      raw_out_of_range_count: raw.filter((n) => n < 1 || n > 355).length
    };
  });
  const used = diagnostics.filter((d) => d.accepted).length;
  const scored = parsed.map((numbers, i) => requestedNumbers(numbers, outputs[i].expected_count));
  const accepted = scored.filter((_, i) => diagnostics[i].accepted);
  const sequence = used ? sequenceShape(accepted, !!artifact.rerank) : null;
  const common = {
    probability: null,
    probability_status: "unavailable",
    used_outputs: used,
    diagnostics,
    sequence,
    method: "shared-detector-v2",
    model_version: { base_sha256: artifact.base_sha256 }
  };
  const notModel = {
    ...common,
    prediction: "",
    prediction_name: "不像语言模型回答",
    family_prediction_name: "",
    results: [],
    decision: "not_model",
    evidence: {
      insufficient: true,
      label: "不像语言模型回答",
      reason: "相邻数字的变化方式与参考库中的语言模型回答不同，常见于程序生成、排序或打乱顺序的数字。未生成排名。",
      threshold: null,
      method: "sequence-shape"
    }
  };
  if (options.allowPartial && used > 0 && used < 3 && outputs.length <= 3) {
    if (!sequence.model_like)
      return notModel;
    const ranking = rankSharedNumbers(accepted, artifact);
    const order = artifact.model_ids.map((_, i) => i).sort((i, j) => ranking[j] - ranking[i]);
    const results = order.map((i) => ({
      model: artifact.model_ids[i],
      display_name: bank.models[i].display_name,
      family: bank.models[i].family,
      family_name: bank.models[i].family_name,
      score: ranking[i],
      probability: null
    }));
    const first = order[0];
    return {
      ...common,
      method: "shared-ranker-partial-v1",
      decision: "partial",
      prediction: results[0].model,
      prediction_name: results[0].display_name,
      family_prediction: bank.models[first].family,
      family_prediction_name: bank.models[first].family_name,
      results,
      ranking_score: ranking[first],
      calibration: null,
      evidence: {
        insufficient: true,
        label: "部分样本排名",
        reason: `使用 ${used}/3 条有效回答生成排名。补齐三条有效回答后才能计算置信度。`,
        threshold: null,
        method: "partial-sample-ranking"
      }
    };
  }
  if (outputs.length !== 3 || used !== 3)
    return {
      ...common,
      prediction: "",
      prediction_name: "暂不可评分",
      family_prediction_name: "",
      results: [],
      decision: "unscorable",
      evidence: {
        insufficient: true,
        label: "需要三条完整回答",
        reason: `当前有 ${used}/${outputs.length} 条有效回答。请补齐原来的三条回答后重新检测。`,
        threshold: null,
        method: "complete-three-answers"
      }
    };
  if (!sequence.model_like)
    return notModel;
  const ranking = rankSharedNumbers(scored, artifact);
  const probabilities = calibrateRanking(ranking, artifact);
  const order = artifact.model_ids.map((_, i) => i).sort((i, j) => ranking[j] - ranking[i]);
  const results = order.map((i) => ({
    model: artifact.model_ids[i],
    display_name: bank.models[i].display_name,
    family: bank.models[i].family,
    family_name: bank.models[i].family_name,
    score: ranking[i],
    probability: probabilities?.[i] ?? null
  }));
  const first = order[0];
  return {
    ...common,
    prediction: results[0].model,
    prediction_name: results[0].display_name,
    family_prediction: bank.models[first].family,
    family_prediction_name: bank.models[first].family_name,
    results,
    ranking_score: ranking[first],
    probability: results[0].probability,
    probability_status: probabilities ? "reference_calibrated" : "unavailable",
    probability_scope: probabilities ? "reference-closed-set" : null,
    calibration: probabilities ? {
      method: artifact.calibration.method,
      run: artifact.calibration.calibration_run,
      tau: rankingTemperature(artifact),
      sha256: artifact.calibration_sha256 ?? null
    } : null,
    evidence: {
      insufficient: true,
      label: probabilities ? "库内校准排名" : "未校准排名",
      reason: probabilities ? "置信度是参考库内的闭集相对概率，不包含库外模型。" : "校准参数与当前检测器不匹配，置信度不可用。候选顺序由排名分数决定。",
      threshold: null,
      method: probabilities ? "reference-calibrated-ranking" : "uncalibrated-ranking"
    }
  };
}

// shared/tokenizer-posterior.ts
var TOKENIZER_MODEL = {
  prior: { known: 0.8, relative: 0.1, alien: 0.1 },
  knownRates: [[0.02, 0.4], [0.06, 0.4], [0.15, 0.2]],
  relativeRates: [[0.2, 0.3], [0.4, 0.4], [0.7, 0.3]],
  narrow: 0.02,
  wide: 0.85,
  floor: 0.000001,
  offsetWindow: 3,
  alienSpread: 0.15,
  minimumProbes: 4,
  maximumProbes: 20,
  stopAt: 0.99,
  minimumGain: 0.0001,
  planned: 24
};
var prepared = new WeakMap;
var BASELINE_RATE = TOKENIZER_MODEL.knownRates[0][0];
var densityTables = new Map;
var plans = new WeakMap;
var initialPlans = new WeakMap;

// shared/detect-run.ts
function englishAnalysis(analysis) {
  let label, reason;
  if (analysis.decision === "unscorable") {
    label = "Not enough valid samples";
    reason = `Received ${analysis.used_outputs}/3 valid samples. Three valid samples are required.`;
  } else if (analysis.decision === "not_model") {
    label = "Not like a language model reply";
    reason = "Consecutive numbers change differently from the language-model replies in the reference bank. Program-generated, sorted or shuffled numbers often do this. No ranking was produced.";
  } else if (analysis.decision === "partial") {
    label = "Partial sample ranking";
    reason = `Ranked ${analysis.used_outputs} valid sample${analysis.used_outputs === 1 ? "" : "s"}. Confidence requires three valid samples.`;
  } else if (analysis.probability_status === "reference_calibrated") {
    label = "Calibrated ranking";
    reason = "Confidence is a closed-set probability within the reference bank.";
  } else {
    label = "Uncalibrated ranking";
    reason = "The confidence calibration does not match this detector. Confidence is unavailable.";
  }
  return {
    ...analysis,
    prediction_name: analysis.decision === "unscorable" ? "Not scored" : analysis.decision === "not_model" ? "Not a model reply" : analysis.prediction_name,
    evidence: { ...analysis.evidence, label, reason }
  };
}
function scoreRound(round, options, bank, detector) {
  round.outputs = round.samples.map((sample) => ({
    text: acceptedSample(sample) ? sample.text : "",
    expected_count: sample.expectedCount
  }));
  const accepted = round.samples.filter(acceptedSample).length;
  if (!accepted || options.strict && accepted !== 3) {
    round.error = options.strict ? `Strict mode requires 3/3 successful samples; received ${accepted}/3.` : "No valid samples. This round cannot be scored.";
    return;
  }
  try {
    round.analysis = englishAnalysis(analyzeSharedOutputs(round.outputs, bank, detector, { allowPartial: !options.strict }));
    if (!round.analysis.results.length)
      round.error = round.analysis.evidence.reason;
  } catch {
    round.error = "Scoring failed. Check that the reference bank and detector files are valid.";
  }
}
function newRound(index, challenges) {
  return {
    index,
    challenges,
    outputs: [],
    startedAt: Date.now(),
    samples: challenges.map((challenge) => ({ state: "queued", text: "", rawText: "", count: 0, expectedCount: challenge.expected_count }))
  };
}
async function runRound(round, options, bank, detector, signal, onSample, request = requestSample) {
  let next = 0;
  const worker = async () => {
    while (!signal.aborted && next < round.challenges.length) {
      const index = next++;
      round.samples[index] = await request(options, round.challenges[index], signal, (sample) => {
        round.samples[index] = sample;
        onSample(index);
      });
    }
  };
  await Promise.all(Array.from({ length: options.parallel }, worker));
  if (signal.aborted) {
    round.samples.forEach((sample, index) => {
      if (sample.state !== "queued")
        return;
      round.samples[index] = { ...sample, state: "cancelled", error: "Cancelled before dispatch." };
      onSample(index);
    });
    round.outputs = round.samples.map((sample) => ({ text: acceptedSample(sample) ? sample.text : "", expected_count: sample.expectedCount }));
    round.error = "Cancelled. This round was not scored.";
  } else
    scoreRound(round, options, bank, detector);
  round.finishedAt = Date.now();
}

// sdk/ts/src/analysis.ts
var SCORING_FAILED = "Scoring failed. Check that the reference bank and detector files are valid.";
function canonicalAnalysis(a) {
  const extra = a;
  return {
    decision: a.decision ?? "scored",
    prediction: a.prediction,
    prediction_name: a.prediction_name,
    family_prediction: extra.family_prediction ?? "",
    family_prediction_name: a.family_prediction_name,
    results: a.results,
    ranking_score: a.ranking_score ?? null,
    probability: a.probability,
    probability_status: extra.probability_status,
    probability_scope: extra.probability_scope ?? null,
    calibration: extra.calibration ?? null,
    used_outputs: a.used_outputs,
    diagnostics: a.diagnostics,
    sequence: a.sequence ?? null,
    method: extra.method,
    model_version: extra.model_version,
    evidence: a.evidence
  };
}
function score(outputs, bank, detector, strict) {
  return canonicalAnalysis(englishAnalysis(analyzeSharedOutputs(outputs, bank, detector, { allowPartial: !strict })));
}
function analyzeOutputs(outputs, bank, detector, strict) {
  if (!Array.isArray(outputs) || outputs.length < 1 || outputs.length > 3 || !outputs.every((item) => item && typeof item.text === "string" && Number.isSafeInteger(item.expected_count) && item.expected_count > 0)) {
    throw new Error("Each input round must contain one to three outputs with text and a positive integer expected_count.");
  }
  const prepared = outputs.map(({ text, expected_count }) => {
    const numbers = parseNumbers(text);
    if (!strict && numbers.length > expected_count)
      text = numbers.slice(0, expected_count).join(", ");
    if (numbers.length < minimumNumbers(expected_count))
      text = "";
    return { text, expected_count };
  });
  try {
    return score(prepared, bank, detector, strict);
  } catch {
    throw new Error(SCORING_FAILED);
  }
}

// sdk/ts/src/config.ts
var FORMATS = { responses: "responses", chat_completions: "openai", messages: "anthropic", gemini: "gemini" };
function detectOptions(input) {
  const baseUrl = String(input.baseUrl ?? "").trim(), apiKey = String(input.apiKey ?? "").trim();
  const model = String(input.model ?? "").trim();
  if (!baseUrl || !apiKey || !model)
    throw new Error("base_url, api_key, and model are required.");
  const api = input.api ?? "responses";
  if (!Object.hasOwn(FORMATS, api))
    throw new Error("api must be responses, chat_completions, messages, or gemini.");
  const serviceTier = input.serviceTier ?? "default";
  if (!SERVICE_TIERS.includes(serviceTier))
    throw new Error("service_tier must be flex, default, fast, or ultrafast.");
  const count = input.count ?? 3, parallel = input.parallel ?? 3, timeout = input.timeout ?? 120;
  if (!Number.isSafeInteger(count) || count < 1 || count > 3)
    throw new Error("count must be an integer from 1 to 3.");
  if (!Number.isSafeInteger(parallel) || parallel < 1 || parallel > 3)
    throw new Error("parallel must be an integer from 1 to 3.");
  if (!Number.isFinite(timeout) || timeout !== 0 && (timeout < 0.001 || timeout > 2147483.647)) {
    throw new Error("timeout must be 0 (no timeout) or between 0.001 and 2147483.647 seconds.");
  }
  const strict = input.strict ?? false;
  if (strict && count !== 3)
    throw new Error("strict requires count 3.");
  const config = {
    baseUrl,
    apiKey,
    model,
    format: FORMATS[api],
    serviceTier,
    stream: input.stream ?? true,
    effort: input.effort ?? ""
  };
  requestEndpoint(config);
  return {
    config,
    count,
    parallel: Math.min(parallel, count),
    repeat: 1,
    strict,
    timeoutMs: Math.round(timeout * 1000),
    tokenizer: false,
    maxProbes: 20
  };
}

// sdk/ts/src/data.ts
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { dirname, join as join2 } from "node:path";

// node_modules/.bun/fzstd@0.1.1/node_modules/fzstd/esm/index.mjs
var ab = ArrayBuffer;
var u8 = Uint8Array;
var u16 = Uint16Array;
var i16 = Int16Array;
var i32 = Int32Array;
var slc = function(v, s, e) {
  if (u8.prototype.slice)
    return u8.prototype.slice.call(v, s, e);
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  var n = new u8(e - s);
  n.set(v.subarray(s, e));
  return n;
};
var fill = function(v, n, s, e) {
  if (u8.prototype.fill)
    return u8.prototype.fill.call(v, n, s, e);
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  for (;s < e; ++s)
    v[s] = n;
  return v;
};
var cpw = function(v, t, s, e) {
  if (u8.prototype.copyWithin)
    return u8.prototype.copyWithin.call(v, t, s, e);
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  while (s < e) {
    v[t++] = v[s++];
  }
};
var ec = [
  "invalid zstd data",
  "window size too large (>2046MB)",
  "invalid block type",
  "FSE accuracy too high",
  "match distance too far back",
  "unexpected EOF"
];
var err = function(ind, msg, nt) {
  var e = new Error(msg || ec[ind]);
  e.code = ind;
  if (Error.captureStackTrace)
    Error.captureStackTrace(e, err);
  if (!nt)
    throw e;
  return e;
};
var rb = function(d, b, n) {
  var i = 0, o = 0;
  for (;i < n; ++i)
    o |= d[b++] << (i << 3);
  return o;
};
var b4 = function(d, b) {
  return (d[b] | d[b + 1] << 8 | d[b + 2] << 16 | d[b + 3] << 24) >>> 0;
};
var rzfh = function(dat, w) {
  var n3 = dat[0] | dat[1] << 8 | dat[2] << 16;
  if (n3 == 3126568 && dat[3] == 253) {
    var flg = dat[4];
    var ss = flg >> 5 & 1, cc = flg >> 2 & 1, df = flg & 3, fcf = flg >> 6;
    if (flg & 8)
      err(0);
    var bt = 6 - ss;
    var db = df == 3 ? 4 : df;
    var di = rb(dat, bt, db);
    bt += db;
    var fsb = fcf ? 1 << fcf : ss;
    var fss = rb(dat, bt, fsb) + (fcf == 1 && 256);
    var ws = fss;
    if (!ss) {
      var wb = 1 << 10 + (dat[5] >> 3);
      ws = wb + (wb >> 3) * (dat[5] & 7);
    }
    if (ws > 2145386496)
      err(1);
    var buf = new u8((w == 1 ? fss || ws : w ? 0 : ws) + 12);
    buf[0] = 1, buf[4] = 4, buf[8] = 8;
    return {
      b: bt + fsb,
      y: 0,
      l: 0,
      d: di,
      w: w && w != 1 ? w : buf.subarray(12),
      e: ws,
      o: new i32(buf.buffer, 0, 3),
      u: fss,
      c: cc,
      m: Math.min(131072, ws)
    };
  } else if ((n3 >> 4 | dat[3] << 20) == 25481893) {
    return b4(dat, 4) + 8;
  }
  err(0);
};
var msb = function(val) {
  var bits = 0;
  for (;1 << bits <= val; ++bits)
    ;
  return bits - 1;
};
var rfse = function(dat, bt, mal) {
  var tpos = (bt << 3) + 4;
  var al = (dat[bt] & 15) + 5;
  if (al > mal)
    err(3);
  var sz = 1 << al;
  var probs = sz, sym = -1, re = -1, i = -1, ht = sz;
  var buf = new ab(512 + (sz << 2));
  var freq = new i16(buf, 0, 256);
  var dstate = new u16(buf, 0, 256);
  var nstate = new u16(buf, 512, sz);
  var bb1 = 512 + (sz << 1);
  var syms = new u8(buf, bb1, sz);
  var nbits = new u8(buf, bb1 + sz);
  while (sym < 255 && probs > 0) {
    var bits = msb(probs + 1);
    var cbt = tpos >> 3;
    var msk = (1 << bits + 1) - 1;
    var val = (dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (tpos & 7) & msk;
    var msk1fb = (1 << bits) - 1;
    var msv = msk - probs - 1;
    var sval = val & msk1fb;
    if (sval < msv)
      tpos += bits, val = sval;
    else {
      tpos += bits + 1;
      if (val > msk1fb)
        val -= msv;
    }
    freq[++sym] = --val;
    if (val == -1) {
      probs += val;
      syms[--ht] = sym;
    } else
      probs -= val;
    if (!val) {
      do {
        var rbt = tpos >> 3;
        re = (dat[rbt] | dat[rbt + 1] << 8) >> (tpos & 7) & 3;
        tpos += 2;
        sym += re;
      } while (re == 3);
    }
  }
  if (sym > 255 || probs)
    err(0);
  var sympos = 0;
  var sstep = (sz >> 1) + (sz >> 3) + 3;
  var smask = sz - 1;
  for (var s = 0;s <= sym; ++s) {
    var sf = freq[s];
    if (sf < 1) {
      dstate[s] = -sf;
      continue;
    }
    for (i = 0;i < sf; ++i) {
      syms[sympos] = s;
      do {
        sympos = sympos + sstep & smask;
      } while (sympos >= ht);
    }
  }
  if (sympos)
    err(0);
  for (i = 0;i < sz; ++i) {
    var ns = dstate[syms[i]]++;
    var nb = nbits[i] = al - msb(ns);
    nstate[i] = (ns << nb) - sz;
  }
  return [tpos + 7 >> 3, {
    b: al,
    s: syms,
    n: nbits,
    t: nstate
  }];
};
var rhu = function(dat, bt) {
  var i = 0, wc = -1;
  var buf = new u8(292), hb = dat[bt];
  var hw = buf.subarray(0, 256);
  var rc = buf.subarray(256, 268);
  var ri = new u16(buf.buffer, 268);
  if (hb < 128) {
    var _a = rfse(dat, bt + 1, 6), ebt = _a[0], fdt = _a[1];
    bt += hb;
    var epos = ebt << 3;
    var lb = dat[bt];
    if (!lb)
      err(0);
    var st1 = 0, st2 = 0, btr1 = fdt.b, btr2 = btr1;
    var fpos = (++bt << 3) - 8 + msb(lb);
    for (;; ) {
      fpos -= btr1;
      if (fpos < epos)
        break;
      var cbt = fpos >> 3;
      st1 += (dat[cbt] | dat[cbt + 1] << 8) >> (fpos & 7) & (1 << btr1) - 1;
      hw[++wc] = fdt.s[st1];
      fpos -= btr2;
      if (fpos < epos)
        break;
      cbt = fpos >> 3;
      st2 += (dat[cbt] | dat[cbt + 1] << 8) >> (fpos & 7) & (1 << btr2) - 1;
      hw[++wc] = fdt.s[st2];
      btr1 = fdt.n[st1];
      st1 = fdt.t[st1];
      btr2 = fdt.n[st2];
      st2 = fdt.t[st2];
    }
    if (++wc > 255)
      err(0);
  } else {
    wc = hb - 127;
    for (;i < wc; i += 2) {
      var byte = dat[++bt];
      hw[i] = byte >> 4;
      hw[i + 1] = byte & 15;
    }
    ++bt;
  }
  var wes = 0;
  for (i = 0;i < wc; ++i) {
    var wt = hw[i];
    if (wt > 11)
      err(0);
    wes += wt && 1 << wt - 1;
  }
  var mb = msb(wes) + 1;
  var ts = 1 << mb;
  var rem = ts - wes;
  if (rem & rem - 1)
    err(0);
  hw[wc++] = msb(rem) + 1;
  for (i = 0;i < wc; ++i) {
    var wt = hw[i];
    ++rc[hw[i] = wt && mb + 1 - wt];
  }
  var hbuf = new u8(ts << 1);
  var syms = hbuf.subarray(0, ts), nb = hbuf.subarray(ts);
  ri[mb] = 0;
  for (i = mb;i > 0; --i) {
    var pv = ri[i];
    fill(nb, i, pv, ri[i - 1] = pv + rc[i] * (1 << mb - i));
  }
  if (ri[0] != ts)
    err(0);
  for (i = 0;i < wc; ++i) {
    var bits = hw[i];
    if (bits) {
      var code = ri[bits];
      fill(syms, i, code, ri[bits] = code + (1 << mb - bits));
    }
  }
  return [bt, {
    n: nb,
    b: mb,
    s: syms
  }];
};
var dllt = rfse(/* @__PURE__ */ new u8([
  81,
  16,
  99,
  140,
  49,
  198,
  24,
  99,
  12,
  33,
  196,
  24,
  99,
  102,
  102,
  134,
  70,
  146,
  4
]), 0, 6)[1];
var dmlt = rfse(/* @__PURE__ */ new u8([
  33,
  20,
  196,
  24,
  99,
  140,
  33,
  132,
  16,
  66,
  8,
  33,
  132,
  16,
  66,
  8,
  33,
  68,
  68,
  68,
  68,
  68,
  68,
  68,
  68,
  36,
  9
]), 0, 6)[1];
var doct = rfse(/* @__PURE__ */ new u8([
  32,
  132,
  16,
  66,
  102,
  70,
  68,
  68,
  68,
  68,
  36,
  73,
  2
]), 0, 5)[1];
var b2bl = function(b, s) {
  var len = b.length, bl = new i32(len);
  for (var i = 0;i < len; ++i) {
    bl[i] = s;
    s += 1 << b[i];
  }
  return bl;
};
var llb = /* @__PURE__ */ new u8((/* @__PURE__ */ new i32([
  0,
  0,
  0,
  0,
  16843009,
  50528770,
  134678020,
  202050057,
  269422093
])).buffer, 0, 36);
var llbl = /* @__PURE__ */ b2bl(llb, 0);
var mlb = /* @__PURE__ */ new u8((/* @__PURE__ */ new i32([
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  16843009,
  50528770,
  117769220,
  185207048,
  252579084,
  16
])).buffer, 0, 53);
var mlbl = /* @__PURE__ */ b2bl(mlb, 3);
var dhu = function(dat, out, hu) {
  var len = dat.length, ss = out.length, lb = dat[len - 1], msk = (1 << hu.b) - 1, eb = -hu.b;
  if (!lb)
    err(0);
  var st = 0, btr = hu.b, pos = (len << 3) - 8 + msb(lb) - btr, i = -1;
  for (;pos > eb && i < ss; ) {
    var cbt = pos >> 3;
    var val = (dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (pos & 7);
    st = (st << btr | val) & msk;
    out[++i] = hu.s[st];
    pos -= btr = hu.n[st];
  }
  if (pos != eb || i + 1 != ss)
    err(0);
};
var dhu4 = function(dat, out, hu) {
  var bt = 6;
  var ss = out.length, sz1 = ss + 3 >> 2, sz2 = sz1 << 1, sz3 = sz1 + sz2;
  dhu(dat.subarray(bt, bt += dat[0] | dat[1] << 8), out.subarray(0, sz1), hu);
  dhu(dat.subarray(bt, bt += dat[2] | dat[3] << 8), out.subarray(sz1, sz2), hu);
  dhu(dat.subarray(bt, bt += dat[4] | dat[5] << 8), out.subarray(sz2, sz3), hu);
  dhu(dat.subarray(bt), out.subarray(sz3), hu);
};
var rzb = function(dat, st, out) {
  var _a;
  var bt = st.b;
  var b0 = dat[bt], btype = b0 >> 1 & 3;
  st.l = b0 & 1;
  var sz = b0 >> 3 | dat[bt + 1] << 5 | dat[bt + 2] << 13;
  var ebt = (bt += 3) + sz;
  if (btype == 1) {
    if (bt >= dat.length)
      return;
    st.b = bt + 1;
    if (out) {
      fill(out, dat[bt], st.y, st.y += sz);
      return out;
    }
    return fill(new u8(sz), dat[bt]);
  }
  if (ebt > dat.length)
    return;
  if (btype == 0) {
    st.b = ebt;
    if (out) {
      out.set(dat.subarray(bt, ebt), st.y);
      st.y += sz;
      return out;
    }
    return slc(dat, bt, ebt);
  }
  if (btype == 2) {
    var b3 = dat[bt], lbt = b3 & 3, sf = b3 >> 2 & 3;
    var lss = b3 >> 4, lcs = 0, s4 = 0;
    if (lbt < 2) {
      if (sf & 1)
        lss |= dat[++bt] << 4 | (sf & 2 && dat[++bt] << 12);
      else
        lss = b3 >> 3;
    } else {
      s4 = sf;
      if (sf < 2)
        lss |= (dat[++bt] & 63) << 4, lcs = dat[bt] >> 6 | dat[++bt] << 2;
      else if (sf == 2)
        lss |= dat[++bt] << 4 | (dat[++bt] & 3) << 12, lcs = dat[bt] >> 2 | dat[++bt] << 6;
      else
        lss |= dat[++bt] << 4 | (dat[++bt] & 63) << 12, lcs = dat[bt] >> 6 | dat[++bt] << 2 | dat[++bt] << 10;
    }
    ++bt;
    var buf = out ? out.subarray(st.y, st.y + st.m) : new u8(st.m);
    var spl = buf.length - lss;
    if (lbt == 0)
      buf.set(dat.subarray(bt, bt += lss), spl);
    else if (lbt == 1)
      fill(buf, dat[bt++], spl);
    else {
      var hu = st.h;
      if (lbt == 2) {
        var hud = rhu(dat, bt);
        lcs += bt - (bt = hud[0]);
        st.h = hu = hud[1];
      } else if (!hu)
        err(0);
      (s4 ? dhu4 : dhu)(dat.subarray(bt, bt += lcs), buf.subarray(spl), hu);
    }
    var ns = dat[bt++];
    if (ns) {
      if (ns == 255)
        ns = (dat[bt++] | dat[bt++] << 8) + 32512;
      else if (ns > 127)
        ns = ns - 128 << 8 | dat[bt++];
      var scm = dat[bt++];
      if (scm & 3)
        err(0);
      var dts = [dmlt, doct, dllt];
      for (var i = 2;i > -1; --i) {
        var md = scm >> (i << 1) + 2 & 3;
        if (md == 1) {
          var rbuf = new u8([0, 0, dat[bt++]]);
          dts[i] = {
            s: rbuf.subarray(2, 3),
            n: rbuf.subarray(0, 1),
            t: new u16(rbuf.buffer, 0, 1),
            b: 0
          };
        } else if (md == 2) {
          _a = rfse(dat, bt, 9 - (i & 1)), bt = _a[0], dts[i] = _a[1];
        } else if (md == 3) {
          if (!st.t)
            err(0);
          dts[i] = st.t[i];
        }
      }
      var _b = st.t = dts, mlt = _b[0], oct = _b[1], llt = _b[2];
      var lb = dat[ebt - 1];
      if (!lb)
        err(0);
      var spos = (ebt << 3) - 8 + msb(lb) - llt.b, cbt = spos >> 3, oubt = 0;
      var lst = (dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << llt.b) - 1;
      cbt = (spos -= oct.b) >> 3;
      var ost = (dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << oct.b) - 1;
      cbt = (spos -= mlt.b) >> 3;
      var mst = (dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << mlt.b) - 1;
      for (++ns;--ns; ) {
        var llc = llt.s[lst];
        var lbtr = llt.n[lst];
        var mlc = mlt.s[mst];
        var mbtr = mlt.n[mst];
        var ofc = oct.s[ost];
        var obtr = oct.n[ost];
        cbt = (spos -= ofc) >> 3;
        var ofp = 1 << ofc;
        var off = ofp + ((dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16 | dat[cbt + 3] << 24) >>> (spos & 7) & ofp - 1);
        cbt = (spos -= mlb[mlc]) >> 3;
        var ml = mlbl[mlc] + ((dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (spos & 7) & (1 << mlb[mlc]) - 1);
        cbt = (spos -= llb[llc]) >> 3;
        var ll = llbl[llc] + ((dat[cbt] | dat[cbt + 1] << 8 | dat[cbt + 2] << 16) >> (spos & 7) & (1 << llb[llc]) - 1);
        cbt = (spos -= lbtr) >> 3;
        lst = llt.t[lst] + ((dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << lbtr) - 1);
        cbt = (spos -= mbtr) >> 3;
        mst = mlt.t[mst] + ((dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << mbtr) - 1);
        cbt = (spos -= obtr) >> 3;
        ost = oct.t[ost] + ((dat[cbt] | dat[cbt + 1] << 8) >> (spos & 7) & (1 << obtr) - 1);
        if (off > 3) {
          st.o[2] = st.o[1];
          st.o[1] = st.o[0];
          st.o[0] = off -= 3;
        } else {
          var idx = off - (ll != 0);
          if (idx) {
            off = idx == 3 ? st.o[0] - 1 : st.o[idx];
            if (idx > 1)
              st.o[2] = st.o[1];
            st.o[1] = st.o[0];
            st.o[0] = off;
          } else
            off = st.o[0];
        }
        for (var i = 0;i < ll; ++i) {
          buf[oubt + i] = buf[spl + i];
        }
        oubt += ll, spl += ll;
        var stin = oubt - off;
        if (stin < 0) {
          var len = -stin;
          var bs = st.e + stin;
          if (len > ml)
            len = ml;
          for (var i = 0;i < len; ++i) {
            buf[oubt + i] = st.w[bs + i];
          }
          oubt += len, ml -= len, stin = 0;
        }
        for (var i = 0;i < ml; ++i) {
          buf[oubt + i] = buf[stin + i];
        }
        oubt += ml;
      }
      if (oubt != spl) {
        while (spl < buf.length) {
          buf[oubt++] = buf[spl++];
        }
      } else
        oubt = buf.length;
      if (out)
        st.y += oubt;
      else
        buf = slc(buf, 0, oubt);
    } else if (out) {
      st.y += lss;
      if (spl) {
        for (var i = 0;i < lss; ++i) {
          buf[i] = buf[spl + i];
        }
      }
    } else if (spl)
      buf = slc(buf, spl);
    st.b = ebt;
    return buf;
  }
  err(2);
};
var cct = function(bufs, ol) {
  if (bufs.length == 1)
    return bufs[0];
  var buf = new u8(ol);
  for (var i = 0, b = 0;i < bufs.length; ++i) {
    var chk = bufs[i];
    buf.set(chk, b);
    b += chk.length;
  }
  return buf;
};
function decompress(dat, buf) {
  var bufs = [], nb = +!buf;
  var bt = 0, ol = 0;
  for (;dat.length; ) {
    var st = rzfh(dat, nb || buf);
    if (typeof st == "object") {
      if (nb) {
        buf = null;
        if (st.w.length == st.u) {
          bufs.push(buf = st.w);
          ol += st.u;
        }
      } else {
        bufs.push(buf);
        st.e = 0;
      }
      for (;!st.l; ) {
        var blk = rzb(dat, st, buf);
        if (!blk)
          err(5);
        if (buf)
          st.e = st.y;
        else {
          bufs.push(blk);
          ol += blk.length;
          cpw(st.w, 0, blk.length);
          st.w.set(blk, st.w.length - blk.length);
        }
      }
      bt = st.b + st.c * 4;
    } else
      bt = st;
    dat = dat.subarray(bt);
  }
  return cct(bufs, ol);
}

// shared/cache-dir.ts
import { homedir } from "node:os";
import { join } from "node:path";
function cacheRoot() {
  const home = homedir();
  const root = process.env.XDG_CACHE_HOME || (process.platform === "darwin" ? join(home, "Library/Caches") : process.platform === "win32" ? process.env.LOCALAPPDATA || join(home, "AppData/Local") : join(home, ".cache"));
  return join(root, "lmfpd");
}

// shared/detector-codec.ts
function decodeDetector(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const headerLength = view.getUint32(0, true), start = Math.ceil((4 + headerLength) / 4) * 4;
  const count = (data.length - start) / 4;
  const raw = new Uint8Array(count * 4);
  for (let i = 0;i < count; i++)
    for (let b = 0;b < 4; b++)
      raw[i * 4 + b] = data[start + b * count + i];
  const little = new DataView(raw.buffer), floats = new Float32Array(count);
  for (let i = 0;i < count; i++)
    floats[i] = little.getFloat32(i * 4, true);
  return JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + headerLength)), (_, value) => value && typeof value === "object" && ("$f32" in value) ? Array.from(floats.subarray(value.$f32, value.$f32 + value.n)) : value);
}

// sdk/ts/src/types.ts
var DEFAULT_DATA_URLS = [
  "https://lm.ikale.io/data/",
  "https://cdn.jsdmirror.com/npm/lmfpd-data@latest/"
];

// sdk/ts/src/data.ts
var DATA_SCHEMA = "lmfpd-data-v1";
var DETECTOR_SCHEMA = "shared-detector-v2";
var DETECTOR = "shared_detector.bin";
var text = (bytes) => new TextDecoder().decode(bytes);
var message = (error) => error instanceof Error ? error.message : String(error);
function referenceData(bank, detector) {
  if (!Array.isArray(bank?.models) || !supportsSharedDetector(bank, detector)) {
    throw new Error("The reference bank does not match its detector.");
  }
  return { bank, detector };
}
async function readDir(dir) {
  const read = async (name, parse) => {
    const path = join2(dir, name);
    try {
      return parse(await readFile(path));
    } catch {
      throw new Error(`Cannot read ${path}.`);
    }
  };
  return referenceData(await read("unified_bank.json", (bytes) => JSON.parse(text(bytes))), await read(DETECTOR, decodeDetector));
}
async function readCache(path) {
  try {
    const [bytes, info] = await Promise.all([readFile(path), stat(path)]);
    const length = bytes.readUInt32LE(0);
    const bundle = JSON.parse(text(bytes.subarray(4, 4 + length)));
    const data = referenceData(bundle, decodeDetector(bytes.subarray(4 + length)));
    return { data, version: bundle.files[DETECTOR].sha256, checkedAt: info.mtimeMs };
  } catch {
    return;
  }
}
async function writeCache(path, bundle, detector) {
  const length = Buffer.alloc(4);
  length.writeUInt32LE(bundle.length);
  const staging = `${path}.tmp-${randomBytes(8).toString("hex")}`;
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(staging, Buffer.concat([length, bundle, detector]));
    await rename(staging, path);
  } catch {
    await rm(staging, { force: true }).catch(() => {});
  }
}
async function download(url, timeoutMs) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok)
    throw new Error(`HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
async function refresh(sources, cachePath, cachedVersion) {
  const failures = [];
  for (const source of sources) {
    try {
      const bundleBytes = await download(`${source}bundle.json`, 1e4);
      const bundle = JSON.parse(text(bundleBytes));
      if (bundle.schema !== DATA_SCHEMA || bundle.detector_schema !== DETECTOR_SCHEMA) {
        throw new Error(`data schema ${bundle.schema}/${bundle.detector_schema} is not supported by this SDK version. Upgrade lmfpd.`);
      }
      const file = bundle.files[DETECTOR];
      if (file.sha256 === cachedVersion) {
        const now = new Date;
        await utimes(cachePath, now, now).catch(() => {});
        return;
      }
      const parts = [];
      for (const part of file.parts)
        parts.push(await download(`${source}chunks/${part}`, 120000));
      const detectorBytes = decompress(Buffer.concat(parts));
      const data = referenceData(bundle, decodeDetector(detectorBytes));
      await writeCache(cachePath, bundleBytes, detectorBytes);
      return data;
    } catch (error) {
      failures.push(`${source} (${message(error)})`);
    }
  }
  throw new Error(`lmfpd: cannot download reference data from ${failures.join(", ")}`);
}
async function loadData(source = DEFAULT_DATA_URLS, cachePath = join2(cacheRoot(), "data.bin"), ttl = 86400) {
  const sources = typeof source === "string" ? [source] : source;
  if (sources.length === 1 && !/^https?:\/\//i.test(sources[0]))
    return readDir(sources[0]);
  const cached = await readCache(cachePath);
  if (!cached)
    return await refresh(sources, cachePath);
  if (Date.now() - cached.checkedAt >= ttl * 1000)
    refresh(sources, cachePath, cached.version).catch(() => {});
  return cached.data;
}

// sdk/ts/src/index.ts
var canonicalSample = (sample) => ({
  state: sample.state,
  text: sample.text,
  raw_text: sample.rawText,
  count: sample.count,
  expected_count: sample.expectedCount,
  first_byte_ms: sample.firstByteMs ?? null,
  response_model: sample.responseModel ?? null,
  response_id: sample.responseId ?? null,
  error: sample.error ?? null
});
var createDetector;

class Detector {
  static {
    createDetector = (data) => new Detector(data);
  }
  #data;
  builtAt;
  constructor(data) {
    this.#data = data;
    this.builtAt = data.bank.built_at;
  }
  analyze(outputs, options = {}) {
    return analyzeOutputs(outputs, this.#data.bank, this.#data.detector, options.strict ?? false);
  }
  async detect(config, { signal, onSample } = {}) {
    const options = detectOptions(config);
    if (signal?.aborted)
      return { challenges: [], samples: [], analysis: null, error: "Cancelled. This round was not scored." };
    const round = newRound(1, generateChallenges(options.count));
    const emit = onSample ? (index) => {
      try {
        onSample(index, canonicalSample(round.samples[index]));
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    } : () => {};
    round.samples.forEach((_, index) => emit(index));
    await runRound(round, options, this.#data.bank, this.#data.detector, signal ?? new AbortController().signal, emit);
    return {
      challenges: round.challenges,
      samples: round.samples.map(canonicalSample),
      analysis: round.analysis ? canonicalAnalysis(round.analysis) : null,
      error: round.error ?? null
    };
  }
}
async function loadDetector(options = {}) {
  return createDetector(await loadData(options.source, options.cache, options.ttl));
}
function generateChallenges2(count = 3) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 3)
    throw new Error("count must be an integer from 1 to 3.");
  return generateChallenges(count);
}
function parseNumbers2(text) {
  return parseNumbers(text);
}
function buildRequest(config, prompt) {
  try {
    return buildDetectRequest(detectOptions(config).config, prompt);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
async function requestSample2(config, challenge) {
  return canonicalSample(await requestSample(detectOptions(config), challenge, new AbortController().signal, () => {}));
}
export {
  DEFAULT_DATA_URLS,
  Detector,
  buildRequest,
  generateChallenges2 as generateChallenges,
  loadDetector,
  parseNumbers2 as parseNumbers,
  requestSample2 as requestSample
};
