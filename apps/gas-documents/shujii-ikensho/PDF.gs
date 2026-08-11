/* ================================================================
 *  主治医意見書作成システム — PDF.gs
 *  厚労省書式に準拠した2ページPDF生成
 * ================================================================ */

function createPdfBlob_(pdfData, fileName) {
  var d = pdfData.detail;
  var c = pdfData.config;

  var css = '<style>'
    + '@page { size: A4; margin: 10mm 12mm; }'
    + 'body { font-family: "MS Gothic","MSGothic","Hiragino Kaku Gothic Pro",sans-serif; color: #000; font-size: 8.5pt; line-height: 1.35; margin: 0; padding: 0; }'
    + 'h1 { text-align: center; font-size: 14pt; margin: 4px 0 8px; font-weight: bold; }'
    + 'table { width: 100%; border-collapse: collapse; table-layout: fixed; }'
    + 'td, th { border: 1px solid #000; padding: 2px 4px; vertical-align: top; word-wrap: break-word; overflow-wrap: break-word; }'
    + '.lbl { background: #f5f5f5; font-weight: bold; text-align: center; vertical-align: middle; white-space: nowrap; }'
    + '.lbl-wrap { background: #f5f5f5; font-weight: bold; text-align: center; vertical-align: middle; white-space: normal; }'
    + '.no-border { border: none; }'
    + '.center { text-align: center; }'
    + '.small { font-size: 7.5pt; }'
    + '.sect { background: #e8e8e8; font-weight: bold; text-align: center; padding: 3px; }'
    + '.check { font-family: "MS Gothic"; }'
    + '.page-break { page-break-before: always; }'
    + 'tr { page-break-inside: avoid; }'
    + '</style>';

  // Helper functions
  function e(val) {
    if (!val) return '';
    return String(val).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/\n/g,'<br>');
  }

  function chk(val, target) {
    if (!val) return '&#9744;';
    var vals = String(val).split(',').map(function(v){ return v.trim(); });
    return vals.indexOf(target) >= 0 ? '&#9745;' : '&#9744;';
  }

  function radio(val, target) {
    return val === target ? '&#9679;' : '&#9675;';
  }

  // Format date fields
  var opinionDate = d.opinionDate || '';
  var lastExamDate = d.lastExamDate || '';
  // try to format nicely
  function fmtDate(dateStr) {
    if (!dateStr) return '';
    try {
      var dt = new Date(dateStr);
      if (isNaN(dt)) return dateStr;
      return dt.getFullYear() + '年' + (dt.getMonth()+1) + '月' + dt.getDate() + '日';
    } catch(ex) { return dateStr; }
  }

  // Build Page 1 (表)
  var page1 = ''
    + '<h1>主治医意見書</h1>'

    // --- 申請者情報 ---
    + '<table style="margin-bottom:4px;">'
    + '<colgroup><col style="width:14%;"><col style="width:36%;"><col style="width:10%;"><col style="width:40%;"></colgroup>'
    + '<tr><td class="lbl">記入日</td><td>' + fmtDate(opinionDate) + '</td>'
    + '<td class="lbl">作成回数</td><td>' + radio(d.opinionCount,'初回') + ' 初回　' + radio(d.opinionCount,'2回目以上') + ' 2回目以上</td></tr>'
    + '</table>'

    + '<table style="margin-bottom:4px;">'
    + '<colgroup><col style="width:14%;"><col style="width:36%;"><col style="width:8%;"><col style="width:10%;">'
    + '<col style="width:8%;"><col style="width:24%;"></colgroup>'
    + '<tr><td class="lbl">ふりがな</td><td>' + e(d.patientKana) + '</td>'
    + '<td class="lbl">性別</td><td class="center">' + e(d.gender) + '</td>'
    + '<td class="lbl">年齢</td><td class="center">' + e(d.age) + '歳</td></tr>'
    + '<tr><td class="lbl">氏名</td><td colspan="5"><strong>' + e(pdfData.patientName) + '</strong></td></tr>'
    + '<tr><td class="lbl">生年月日</td>'
    + '<td colspan="2">' + e(d.birthEra) + ' ' + e(d.birthY) + '年 ' + e(d.birthM) + '月 ' + e(d.birthD) + '日</td>'
    + '<td class="lbl">〒</td><td colspan="2">' + e(d.zip) + '</td></tr>'
    + '<tr><td class="lbl">住所</td><td colspan="3">' + e(d.address) + '</td>'
    + '<td class="lbl">連絡先</td><td>' + e(d.tel) + '</td></tr>'
    + '</table>'

    // --- 同意 ---
    + '<table style="margin-bottom:4px;">'
    + '<tr><td style="font-size:7.5pt;">'
    + '上記の申請者に関する意見は以下の通りです。主治医として、本意見書が介護サービス計画作成等に利用されることに　'
    + radio(d.consent,'同意する') + ' 同意する　' + radio(d.consent,'同意しない') + ' 同意しない'
    + '</td></tr>'
    + '</table>'

    // --- 医師情報 ---
    + '<table style="margin-bottom:4px;">'
    + '<colgroup><col style="width:18%;"><col style="width:32%;"><col style="width:10%;"><col style="width:18%;"><col style="width:22%;"></colgroup>'
    + '<tr><td class="lbl">医師氏名</td><td>' + e(c.doctorName) + '</td>'
    + '<td class="lbl" rowspan="2">電話<br>FAX</td>'
    + '<td>' + e(c.institutionTel) + '</td><td rowspan="2"></td></tr>'
    + '<tr><td class="lbl">医療機関名</td><td>' + e(c.institutionName) + '</td>'
    + '<td>' + e(c.institutionFax) + '</td></tr>'
    + '<tr><td class="lbl">医療機関所在地</td><td colspan="4">' + e(c.institutionAddr) + '</td></tr>'
    + '</table>'

    // --- (1) 最終診察日 / (2) 回数 / (3) 他科受診 ---
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:22%;"><col style="width:28%;"><col style="width:22%;"><col style="width:28%;"></colgroup>'
    + '<tr><td class="lbl">(1) 最終診察日</td><td>' + fmtDate(lastExamDate) + '</td>'
    + '<td class="lbl">(3) 他科受診</td>'
    + '<td>' + radio(d.otherDeptVisit,'有') + ' 有　' + radio(d.otherDeptVisit,'無') + ' 無</td></tr>'
    + '</table>'

    // --- 他科リスト ---
    + (d.otherDeptVisit === '有' ? '<table style="margin-bottom:2px;"><tr><td class="small" style="padding:1px 4px;">'
    + buildDeptChecks(d) + '</td></tr></table>' : '')

    // --- 1. 傷病に関する意見 ---
    + '<table><tr><td class="sect" colspan="4">1. 傷病に関する意見</td></tr></table>'
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:5%;"><col style="width:45%;"><col style="width:14%;"><col style="width:36%;"></colgroup>'
    + '<tr><td class="lbl-wrap" colspan="4">(1) 診断名及び発症年月日</td></tr>'
    + '<tr><td class="center">1.</td><td>' + e(d.diag1) + '</td><td class="lbl">発症年月日</td><td>' + e(d.diag1Date) + '</td></tr>'
    + '<tr><td class="center">2.</td><td>' + e(d.diag2) + '</td><td class="lbl">発症年月日</td><td>' + e(d.diag2Date) + '</td></tr>'
    + '<tr><td class="center">3.</td><td>' + e(d.diag3) + '</td><td class="lbl">発症年月日</td><td>' + e(d.diag3Date) + '</td></tr>'
    + '</table>'

    // 安定性
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:22%;"><col style="width:78%;"></colgroup>'
    + '<tr><td class="lbl-wrap">(2) 症状としての<br>安定性</td>'
    + '<td>' + radio(d.stability,'安定') + ' 安定　' + radio(d.stability,'不安定') + ' 不安定　' + radio(d.stability,'不明') + ' 不明'
    + (d.stabilityDetail ? '<br>（' + e(d.stabilityDetail) + '）' : '')
    + '</td></tr>'
    + '</table>'

    // 経過及び治療
    + '<table style="margin-bottom:2px;">'
    + '<tr><td class="lbl-wrap" style="white-space:normal;">(3) 生活機能低下の直接の原因となっている傷病の経過及び投薬内容を含む治療内容</td></tr>'
    + '<tr><td style="min-height:60px;height:60px;">' + e(d.courseAndTreatment) + '</td></tr>'
    + '</table>'

    // --- 2. 特別な医療 ---
    + '<table><tr><td class="sect">2. 特別な医療（過去14日間以内に受けた医療のすべてにチェック）</td></tr></table>'
    + '<table style="margin-bottom:2px;">'
    + '<tr><td class="lbl" style="width:12%;">処置内容</td><td class="small">'
    + chk(d.specialMedical,'点滴の管理') + ' 点滴の管理　'
    + chk(d.specialMedical,'中心静脈栄養') + ' 中心静脈栄養　'
    + chk(d.specialMedical,'透析') + ' 透析　'
    + chk(d.specialMedical,'ストーマの処置') + ' ストーマの処置　'
    + chk(d.specialMedical,'酸素療法') + ' 酸素療法<br>'
    + chk(d.specialMedical,'レスピレーター') + ' レスピレーター　'
    + chk(d.specialMedical,'気管切開の処置') + ' 気管切開の処置　'
    + chk(d.specialMedical,'疼痛の看護') + ' 疼痛の看護　'
    + chk(d.specialMedical,'経管栄養') + ' 経管栄養'
    + '</td></tr>'
    + '<tr><td class="lbl">特別な対応</td><td class="small">'
    + chk(d.specialMedical,'モニター測定') + ' モニター測定（血圧、心拍、酸素飽和度等）　'
    + chk(d.specialMedical,'褥瘡の処置') + ' 褥瘡の処置　'
    + chk(d.specialMedical,'カテーテル') + ' カテーテル'
    + '</td></tr>'
    + '</table>'

    // --- 3. 心身の状態 ---
    + '<table><tr><td class="sect">3. 心身の状態に関する意見</td></tr></table>'

    // (1) ADL
    + '<table style="margin-bottom:2px;">'
    + '<tr><td class="lbl-wrap" style="width:22%;">(1) 日常生活の<br>自立度等</td><td>'
    + '<strong>障害高齢者:</strong> '
    + buildRadioLine(['自立','J1','J2','A1','A2','B1','B2','C1','C2'], d.adlDisability)
    + '<br><strong>認知症高齢者:</strong> '
    + buildRadioLine(['自立','I','IIa','IIb','IIIa','IIIb','IV','M'], d.adlDementia)
    + '</td></tr></table>'

    // (2) 認知症の中核症状
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:22%;"><col style="width:78%;"></colgroup>'
    + '<tr><td class="lbl-wrap" rowspan="3">(2) 認知症の<br>中核症状</td>'
    + '<td>短期記憶: ' + radio(d.shortTermMemory,'問題なし') + ' 問題なし　' + radio(d.shortTermMemory,'問題あり') + ' 問題あり</td></tr>'
    + '<tr><td>認知能力: ' + buildRadioLine(['自立','いくらか困難','見守りが必要','判断できない'], d.cognition) + '</td></tr>'
    + '<tr><td>伝達能力: ' + buildRadioLine(['伝えられる','いくらか困難','具体的要求に限られる','伝えられない'], d.communication) + '</td></tr>'
    + '</table>'

    // (3) BPSD
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:22%;"><col style="width:78%;"></colgroup>'
    + '<tr><td class="lbl-wrap">(3) BPSD</td><td class="small">'
    + radio(d.bpsdNone,'true') + ' 無　' + radio(d.bpsdNone,'false') + ' 有：'
    + chk(d.bpsd,'幻視・幻聴') + ' 幻視幻聴　'
    + chk(d.bpsd,'妄想') + ' 妄想　'
    + chk(d.bpsd,'昼夜逆転') + ' 昼夜逆転　'
    + chk(d.bpsd,'暴言') + ' 暴言　'
    + chk(d.bpsd,'暴行') + ' 暴行　'
    + chk(d.bpsd,'介護への抵抗') + ' 介護への抵抗　'
    + chk(d.bpsd,'徘徊') + ' 徘徊<br>'
    + chk(d.bpsd,'火の不始末') + ' 火の不始末　'
    + chk(d.bpsd,'不潔行為') + ' 不潔行為　'
    + chk(d.bpsd,'異食行動') + ' 異食行動　'
    + chk(d.bpsd,'性的問題行動') + ' 性的問題行動　'
    + chk(d.bpsd,'その他') + ' その他'
    + (d.bpsdOther ? '（' + e(d.bpsdOther) + '）' : '')
    + '</td></tr></table>'

    // (4) その他の精神・神経症状
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:22%;"><col style="width:78%;"></colgroup>'
    + '<tr><td class="lbl-wrap">(4) その他の精神<br>・神経症状</td><td class="small">'
    + radio(d.otherPsychNeuro,'無') + ' 無　' + radio(d.otherPsychNeuro,'有') + ' 有'
    + (d.otherPsychNeuroDetail ? '　[ 症状名: ' + e(d.otherPsychNeuroDetail) : '')
    + (d.otherPsychNeuroSpecialist ? '　専門医受診: ' + e(d.otherPsychNeuroSpecialist) : '')
    + (d.otherPsychNeuroSpecialistName ? '（' + e(d.otherPsychNeuroSpecialistName) + '）' : '')
    + (d.otherPsychNeuroDetail ? ' ]' : '')
    + '</td></tr></table>';

  // Build Page 2 (裏)
  var page2 = ''
    + '<div class="page-break"></div>'
    + '<h1>主治医意見書（続き）</h1>'

    // --- (5) 身体の状態 ---
    + '<table style="margin-bottom:2px;"><tr><td class="sect">(5) 身体の状態</td></tr></table>'

    + '<table style="margin-bottom:2px;">'
    + '<tr><td class="small">'
    + '利き腕: ' + radio(d.dominantHand,'右') + ' 右　' + radio(d.dominantHand,'左') + ' 左　　'
    + '身長: ' + e(d.height) + ' cm　　体重: ' + e(d.weight) + ' kg　　'
    + '（過去6ヶ月の変化: ' + radio(d.weightChange,'増加') + ' 増加　' + radio(d.weightChange,'維持') + ' 維持　' + radio(d.weightChange,'減少') + ' 減少）'
    + '</td></tr></table>'

    + '<table style="margin-bottom:2px;">'
    + '<tr><td class="small">'
    + '四肢欠損: ' + (d.limbDeficiency ? e(d.limbDeficiency) : 'なし')
    + '</td></tr></table>'

    // 麻痺
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:12%;"><col style="width:44%;"><col style="width:44%;"></colgroup>'
    + '<tr><td class="lbl" rowspan="3">麻痺</td>'
    + '<td class="small">右上肢: ' + buildDegree(d.paralysisRU) + '</td>'
    + '<td class="small">左上肢: ' + buildDegree(d.paralysisLU) + '</td></tr>'
    + '<tr><td class="small">右下肢: ' + buildDegree(d.paralysisRL) + '</td>'
    + '<td class="small">左下肢: ' + buildDegree(d.paralysisLL) + '</td></tr>'
    + '<tr><td class="small" colspan="2">その他: '
    + (d.paralysisOtherSite ? e(d.paralysisOtherSite) + ' ' : '') + buildDegree(d.paralysisOther) + '</td></tr>'
    + '</table>'

    // 筋力・拘縮・痛み
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:16%;"><col style="width:17%;"><col style="width:17%;"><col style="width:16%;"><col style="width:17%;"><col style="width:17%;"></colgroup>'
    + '<tr><td class="lbl">筋力の低下</td>'
    + '<td>部位: ' + e(d.muscleWeakness) + '</td>'
    + '<td>程度: ' + buildDegreeInline(d.muscleWeaknessDeg) + '</td>'
    + '<td class="lbl">関節の拘縮</td>'
    + '<td>部位: ' + e(d.jointContracture) + '</td>'
    + '<td>程度: ' + buildDegreeInline(d.jointContractureDeg) + '</td></tr>'
    + '<tr><td class="lbl">関節の痛み</td>'
    + '<td>部位: ' + e(d.jointPain) + '</td>'
    + '<td>程度: ' + buildDegreeInline(d.jointPainDeg) + '</td>'
    + '<td class="lbl">失調・<br>不随意運動</td>'
    + '<td colspan="2" class="small">' + buildAtaxia(d.ataxia) + '</td></tr>'
    + '</table>'

    // 褥瘡・皮膚
    + '<table style="margin-bottom:4px;">'
    + '<colgroup><col style="width:12%;"><col style="width:22%;"><col style="width:16%;"><col style="width:12%;"><col style="width:22%;"><col style="width:16%;"></colgroup>'
    + '<tr><td class="lbl">褥瘡</td>'
    + '<td>部位: ' + e(d.bedsore) + '</td>'
    + '<td>程度: ' + buildDegreeInline(d.bedsoreDeg) + '</td>'
    + '<td class="lbl">その他の<br>皮膚疾患</td>'
    + '<td>部位: ' + e(d.otherSkin) + '</td>'
    + '<td>程度: ' + buildDegreeInline(d.otherSkinDeg) + '</td></tr>'
    + '</table>'

    // --- 4. 生活機能とサービス ---
    + '<table><tr><td class="sect">4. 生活機能とサービスに関する意見</td></tr></table>'

    // (1) 移動
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:14%;"><col style="width:28%;"><col style="width:28%;"><col style="width:30%;"></colgroup>'
    + '<tr><td class="lbl-wrap" rowspan="2">(1) 移動</td>'
    + '<td class="small"><strong>屋外歩行:</strong><br>' + buildRadioLine(['自立','介護があればしている','していない'], d.outdoorWalking) + '</td>'
    + '<td class="small"><strong>車いす:</strong><br>' + buildRadioLine(['用いていない','主に自分で操作','主に他人が操作'], d.wheelchair) + '</td>'
    + '<td class="small"><strong>歩行補助具:</strong><br>'
    + chk(d.walkingAid,'用いていない') + ' 用いていない<br>'
    + chk(d.walkingAid,'屋外で使用') + ' 屋外で使用<br>'
    + chk(d.walkingAid,'屋内で使用') + ' 屋内で使用'
    + '</td></tr>'
    + '</table>'

    // (2) 栄養
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:14%;"><col style="width:43%;"><col style="width:43%;"></colgroup>'
    + '<tr><td class="lbl-wrap">(2) 栄養<br>食生活</td>'
    + '<td class="small">食事: ' + buildRadioLine(['自立ないし何とか自分で食べられる','全面介助'], d.eating)
    + '<br>栄養状態: ' + radio(d.nutrition,'良好') + ' 良好　' + radio(d.nutrition,'不良') + ' 不良</td>'
    + '<td class="small">留意点: ' + e(d.nutritionNote) + '</td></tr>'
    + '</table>'

    // (3) 現在ある/今後の状態
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:14%;"><col style="width:86%;"></colgroup>'
    + '<tr><td class="lbl-wrap">(3) 現在ある/<br>今後発生の<br>可能性の高い<br>状態</td>'
    + '<td class="small">'
    + chk(d.currentOrFutureConditions,'尿失禁') + ' 尿失禁　'
    + chk(d.currentOrFutureConditions,'転倒・骨折') + ' 転倒・骨折　'
    + chk(d.currentOrFutureConditions,'移動能力の低下') + ' 移動能力低下　'
    + chk(d.currentOrFutureConditions,'褥瘡') + ' 褥瘡　'
    + chk(d.currentOrFutureConditions,'心肺機能の低下') + ' 心肺機能低下　'
    + chk(d.currentOrFutureConditions,'閉じこもり') + ' 閉じこもり<br>'
    + chk(d.currentOrFutureConditions,'意欲低下') + ' 意欲低下　'
    + chk(d.currentOrFutureConditions,'徘徊') + ' 徘徊　'
    + chk(d.currentOrFutureConditions,'低栄養') + ' 低栄養　'
    + chk(d.currentOrFutureConditions,'摂食・嚥下機能低下') + ' 摂食嚥下機能低下　'
    + chk(d.currentOrFutureConditions,'脱水') + ' 脱水　'
    + chk(d.currentOrFutureConditions,'易感染性') + ' 易感染性<br>'
    + chk(d.currentOrFutureConditions,'がん等による疼痛') + ' がん等による疼痛　'
    + chk(d.currentOrFutureConditions,'その他') + ' その他'
    + (d.currentOrFutureOther ? '（' + e(d.currentOrFutureOther) + '）' : '')
    + '<br>→ 対処方針: ' + e(d.managementPolicy)
    + '</td></tr></table>'

    // (4) 見通し
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:14%;"><col style="width:86%;"></colgroup>'
    + '<tr><td class="lbl-wrap" style="font-size:7pt;">(4) サービス利用<br>による見通し</td>'
    + '<td>' + radio(d.servicePrognosis,'期待できる') + ' 期待できる　'
    + radio(d.servicePrognosis,'期待できない') + ' 期待できない　'
    + radio(d.servicePrognosis,'不明') + ' 不明</td></tr>'
    + '</table>'

    // (5) 医学的管理
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:14%;"><col style="width:86%;"></colgroup>'
    + '<tr><td class="lbl-wrap" style="font-size:7pt;">(5) 医学的管理<br>の必要性</td>'
    + '<td class="small">'
    + chk(d.medicalManagement,'訪問診療') + ' 訪問診療　'
    + chk(d.medicalManagement,'訪問看護') + ' 訪問看護　'
    + chk(d.medicalManagement,'訪問歯科診療') + ' 訪問歯科診療　'
    + chk(d.medicalManagement,'訪問薬剤管理指導') + ' 訪問薬剤管理指導　'
    + chk(d.medicalManagement,'訪問リハビリテーション') + ' 訪問リハ<br>'
    + chk(d.medicalManagement,'短期入所療養介護') + ' 短期入所療養介護　'
    + chk(d.medicalManagement,'訪問歯科衛生指導') + ' 訪問歯科衛生指導　'
    + chk(d.medicalManagement,'訪問栄養食事指導') + ' 訪問栄養食事指導　'
    + chk(d.medicalManagement,'通所リハビリテーション') + ' 通所リハ<br>'
    + chk(d.medicalManagement,'その他') + ' その他'
    + (d.medicalManagementOther ? '（' + e(d.medicalManagementOther) + '）' : '')
    + '</td></tr></table>'

    // (6) 留意事項
    + '<table style="margin-bottom:2px;">'
    + '<colgroup><col style="width:14%;"><col style="width:86%;"></colgroup>'
    + '<tr><td class="lbl-wrap" style="font-size:7pt;">(6) サービス提供<br>時の留意事項</td>'
    + '<td class="small">'
    + '血圧: ' + radio(d.precautionBP,'特になし') + ' 特になし ' + radio(d.precautionBP,'あり') + ' あり'
    + (d.precautionBPDetail ? '（' + e(d.precautionBPDetail) + '）' : '') + '　　'
    + '移動: ' + radio(d.precautionMove,'特になし') + ' 特になし ' + radio(d.precautionMove,'あり') + ' あり'
    + (d.precautionMoveDetail ? '（' + e(d.precautionMoveDetail) + '）' : '') + '<br>'
    + '摂食: ' + radio(d.precautionEat,'特になし') + ' 特になし ' + radio(d.precautionEat,'あり') + ' あり'
    + (d.precautionEatDetail ? '（' + e(d.precautionEatDetail) + '）' : '') + '　　'
    + '運動: ' + radio(d.precautionExercise,'特になし') + ' 特になし ' + radio(d.precautionExercise,'あり') + ' あり'
    + (d.precautionExerciseDetail ? '（' + e(d.precautionExerciseDetail) + '）' : '') + '<br>'
    + '嚥下: ' + radio(d.precautionSwallow,'特になし') + ' 特になし ' + radio(d.precautionSwallow,'あり') + ' あり'
    + (d.precautionSwallowDetail ? '（' + e(d.precautionSwallowDetail) + '）' : '') + '　　'
    + 'その他: ' + e(d.precautionOther)
    + '</td></tr></table>'

    // (7) 感染症
    + '<table style="margin-bottom:4px;">'
    + '<colgroup><col style="width:14%;"><col style="width:86%;"></colgroup>'
    + '<tr><td class="lbl-wrap">(7) 感染症</td>'
    + '<td>' + radio(d.infection,'無') + ' 無　' + radio(d.infection,'有') + ' 有'
    + (d.infectionDetail ? '（' + e(d.infectionDetail) + '）' : '')
    + '　' + radio(d.infection,'不明') + ' 不明</td></tr>'
    + '</table>'

    // --- 5. 特記すべき事項 ---
    + '<table><tr><td class="sect">5. 特記すべき事項</td></tr></table>'
    + '<table>'
    + '<tr><td style="min-height:80px;height:80px;">' + e(d.specialNotes) + '</td></tr>'
    + '</table>';

  var fullHtml = '<!DOCTYPE html><html><head><meta charset="UTF-8">' + css + '</head><body>'
    + page1 + page2 + '</body></html>';

  var blob = Utilities.newBlob(fullHtml, MimeType.HTML).getAs(MimeType.PDF);
  blob.setName(fileName + ".pdf");
  return blob;
}

/* ---- Helper: build radio line ---- */
function buildRadioLine(options, selected) {
  return options.map(function(opt) {
    return (opt === selected ? '&#9679;' : '&#9675;') + ' ' + opt;
  }).join('　');
}

/* ---- Helper: build degree display ---- */
function buildDegree(val) {
  if (!val) return 'なし';
  return '程度: ' + val;
}

function buildDegreeInline(val) {
  if (!val) return '-';
  return val;
}

/* ---- Helper: build ataxia display ---- */
function buildAtaxia(val) {
  if (!val) return 'なし';
  var items = ['上肢右','上肢左','下肢右','下肢左','体幹右','体幹左'];
  var selected = String(val).split(',').map(function(v){ return v.trim(); });
  return items.map(function(item) {
    return (selected.indexOf(item) >= 0 ? '&#9745;' : '&#9744;') + ' ' + item;
  }).join('　');
}

/* ---- Helper: build dept checks ---- */
function buildDeptChecks(d) {
  var depts = ['内科','精神科','外科','整形外科','脳神経外科','皮膚科','泌尿器科','婦人科','眼科','耳鼻咽喉科','リハビリテーション科','歯科','その他'];
  var od = d.otherDept || '';
  return depts.map(function(dept) {
    var vals = od.split(',').map(function(v){ return v.trim(); });
    return (vals.indexOf(dept) >= 0 ? '&#9745;' : '&#9744;') + ' ' + dept;
  }).join('　') + (d.otherDeptOther ? '（' + d.otherDeptOther + '）' : '');
}
