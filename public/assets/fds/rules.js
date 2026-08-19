(function (root) {
  var productNameRules = {
    fr: {
      labels: ['Nom du produit', 'Nom commercial', 'Nom commercial ou désignation du mélange'],
      subsectionLabels: ['Identificateur de produit'],
    },
    en: {
      labels: ['Product name', 'Trade name'],
      subsectionLabels: ['Product identifier'],
    },
    es: {
      labels: ['Nombre del producto', 'Nombre comercial'],
      subsectionLabels: ['Identificador del producto'],
    },
  };

  function notFound() {
    return 'Not applicable';
  }

  function escapeExpression(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function ocrLabel(label) {
    return escapeExpression(label).replaceAll(' ', '\\s*');
  }

  function ocrSubsectionNumber(number) {
    return number.split('.').map(escapeExpression).join('\\s*[.\\-]?\\s*');
  }

  function normalizeOcrLetterSpacing(value) {
    return value.replace(/\b(?:[A-Za-z]\s+){2,}[A-Za-z]\b/g, function (match) { return match.replace(/\s+/g, ''); });
  }

  function looksLikeFieldLabel(value) {
    return /^1\.\d\b/u.test(value)
      || /:\s*$/u.test(value)
      || /^(?:N[°o]|Num[ée]ro|Code|CAS|CE)\b/iu.test(value);
  }

  function isProductHeading(value, headings) {
    return /^product\s+ident\w*\s*:?$/iu.test(value)
      || headings.some(function (heading) {
        return new RegExp('^' + ocrLabel(heading) + '\\s*:?$', 'iu').test(value);
      });
  }

  function valueAfterHeading(value, headings) {
    for (var i = 0; i < headings.length; i++) {
      var expression = new RegExp('^' + ocrLabel(headings[i]) + '\\s*(?::|-)\\s*(.+)$', 'iu');
      var match = value.match(expression);
      if (match && match[1].trim()) return match[1];
    }
    return undefined;
  }

  function interleavedLabelValue(section, label) {
    var separator = ' ou ';
    var separatorIndex = label.indexOf(separator);
    if (separatorIndex === -1) return undefined;

    var prefix = label.slice(0, separatorIndex + separator.length).trim();
    var suffix = label.slice(separatorIndex + separator.length);

    var expression = new RegExp(
      ocrLabel(prefix) + '\\s+(.+?)\\s+' + ocrLabel(suffix),
      'iu',
    );
    var match = section.match(expression);
    return match ? match[1] : undefined;
  }

  function valueForLabel(section, label) {
    var escapedLabel = ocrLabel(label);
    var expression = new RegExp('(?:^|\\n)\\s*' + escapedLabel + '\\s*(?::|-)\\s*([^\\n]*)', 'imu');
    var match = section.match(expression);
    if (!match) return interleavedLabelValue(section, label);

    if (match[1].trim()) return match[1];

    var followingLine = section.slice((match.index || 0) + match[0].length).match(/^\s*\n\s*([^\n]+)/);
    return (followingLine && !looksLikeFieldLabel(followingLine)) ? followingLine[1] : undefined;
  }

  function contentForSubsectionNumber(section, number) {
    var expression = new RegExp(
      '(?:^|\\n)\\s*' + ocrSubsectionNumber(number) + '\\s*\\.?\\s*([\\s\\S]*?)(?=(?:\\n|\\s)' + ocrSubsectionNumber('1.2') + '\\s|$)',
      'iu',
    );
    var match = section.match(expression);
    return match ? match[1] : '';
  }

  function contentUnderHeading(section, label) {
    var escapedLabel = ocrLabel(label);
    var expression = new RegExp(
      '(?:^|\\n)\\s*' + escapedLabel + '\\s*:?\\s*([\\s\\S]*?)(?=(?:\\n|\\s)1\\.2\\s|$)',
      'iu',
    );
    var match = section.match(expression);
    return match ? match[1] : '';
  }

  function getSubsection(section, number, label) {
    var numberExpression = ocrSubsectionNumber(number);
    var escapedLabel = ocrLabel(label);
    var expression = new RegExp(
      '(?:^|\\n|\\s)' + numberExpression + '\\s*\\.?\\s*' + escapedLabel + '\\s*:?\\s*([\\s\\S]*?)(?=(?:\\n|\\s)' + ocrSubsectionNumber('1.2') + '\\s|$)',
      'iu',
    );
    var match = section.match(expression);
    return match ? match[1] : '';
  }

function getSection(text, number, language) {
    var heading = language === 'es' ? 'SECCI(?:Ó|O)N' : language === 'fr' ? 'RUBRIQUE|SECTION' : 'SECTION';
    var nextNumber = number + 1;
    var nextPattern = '(?:' + heading + ')\\s*' + nextNumber + '\\s*[:.\\-]';
    var expression = new RegExp(
      '(?:' + heading + ')\\s*' + number + '\\s*[:.\\-][\\s\\S]*?(?=' + nextPattern + '|$)',
      'i',
    );
    var match = text.match(expression);
    if (match) return match[0];

    var headPattern = '(?:^|\\n)\\s*' + number + '\\s*[:.\\-]\\s*[A-Z]';
    nextPattern = '(?:^|\\n)\\s*' + nextNumber + '\\s*[:.\\-]\\s*[A-Z]';
    var startMatch = text.match(new RegExp(headPattern, 'im'));
    if (!startMatch) return '';
    var nextMatch = text.slice(startMatch.index + startMatch[0].length).match(new RegExp(nextPattern, 'im'));
    var endIndex = nextMatch ? startMatch.index + startMatch[0].length + nextMatch.index : text.length;
    return text.slice(startMatch.index, endIndex);
  }

  function cleanValue(value) {
    var cleaned = value
      .replace(/(?:article\s*number|reach\s*registration\s*number)[\s\S]*$/iu, '')
      .replace(/\bFDB\s*\(\s*biodiesel\s*bottoms\s*\)\s*refined\b/iu, 'FBD (biodiesel bottoms) refined');
    cleaned = cleaned.replace(/\s+/g, ' ').replace(/^[\s:;,-]+|[\s:;,-]+$/g, '').slice(0, 180);
    return cleaned || notFound();
  }

  function fallbackValue(subsection, rule) {
    if (!subsection) return undefined;

    var lines = subsection
      .split('\n')
      .map(function (line) { return line.trim(); })
      .filter(function (line) { return line.length > 0; });

    for (var i = 0; i < lines.length; i++) {
      var inlineValue = valueAfterHeading(lines[i], rule.subsectionLabels.concat(rule.labels));
      if (inlineValue) return inlineValue;
      if (isProductHeading(lines[i], rule.subsectionLabels.concat(rule.labels))) continue;
      if (!looksLikeFieldLabel(lines[i])) return lines[i];
    }

    return undefined;
  }

  function productName(section1, language) {
    var rule = productNameRules[language];
    var normalizedSection = normalizeOcrLetterSpacing(section1);
    var subsection, numberedSubsection;

    for (var i = 0; i < rule.subsectionLabels.length; i++) {
      var label = rule.subsectionLabels[i];
      subsection = getSubsection(normalizedSection, '1.1', label) || contentUnderHeading(normalizedSection, label);
      if (subsection !== '') break;
    }

    if (!subsection || subsection === '') {
      numberedSubsection = contentForSubsectionNumber(normalizedSection, '1.1');
    }

    var searchArea = subsection || numberedSubsection || normalizedSection;

    var sortedLabels = rule.labels.slice().sort(function (first, second) { return second.length - first.length; });
    for (var j = 0; j < sortedLabels.length; j++) {
      var value = valueForLabel(searchArea, sortedLabels[j]);
      if (value) return cleanValue(value);
    }

    var fallbackArea = subsection || numberedSubsection;
    var fallback = fallbackArea ? fallbackValue(fallbackArea, rule) : undefined;
    return fallback ? cleanValue(fallback) : notFound();
  }

  function unNumber(section14, language) {
    var labels = language === 'fr'
      ? 'Code\\s+(?:ONU|UN)|Num[ée]ro\\s+(?:ONU|UN)|N[°o]\\s*(?:ONU|UN)'
      : 'UN\\s+(?:number|No\\.?)\\s*(?:ADR)?';
    var expression = new RegExp(
      '(?:' + labels + ')[^0-9]{0,80}?(?:UN\\s*)?(\\d{4})\\b',
      'iu',
    );
    var match = section14.match(expression);
    return match ? match[1] : notFound();
  }

  function uniqueCodes(codes) {
    var seen = {};
    return codes.filter(function (c) { return seen.hasOwnProperty(c) ? false : (seen[c] = true); });
  }

  function extractHCodes(text) {
    var hazardLabels = ['Hazard statements', 'Mentions de danger', 'Indicaciones de peligro', 'Hazard statements (CLP)'];
    var idx = text.length;
    for (var i = 0; i < hazardLabels.length; i++) {
      var found = text.search(new RegExp(escapeExpression(hazardLabels[i]), 'iu'));
      if (found !== -1 && found < idx) idx = found;
    }
    var searchText = idx < text.length ? text.slice(0, idx) : text;
    var codes = searchText.match(/(?<!EU)H\d{3}[A-Za-z]{0,2}(?!\w)/gu);
    return codes ? uniqueCodes(codes) : [];
  }

  function extractPCodes(text) {
    var normalized = text.replace(/(P\d{3})\s*[+,]\s*(?=P)/gu, '$1+');
    var codes = normalized.match(/P\d{3}(?:\+P\d{3})*/gu);
    return codes ? uniqueCodes(codes) : [];
  }

  function hazardStatements(section2) {
    return extractHCodes(section2);
  }

  function precautionaryStatements(section2) {
    return extractPCodes(section2);
  }

  function extractFdsData(text, language) {
    var section1 = getSection(text, 1, language) || text;
    var section2 = getSection(text, 2, language) || text;
    var section14 = getSection(text, 14, language) || text;
    return {
      product_name: productName(section1, language),
      hazard_statements: hazardStatements(section2),
      precautionary_statements: precautionaryStatements(section2),
      un_number: unNumber(section14, language),
    };
  }

  root.FdsRules = {
    extractFdsData: extractFdsData,
    productName: productName,
    unNumber: unNumber,
    hazardStatements: hazardStatements,
    precautionaryStatements: precautionaryStatements,
  };
})(typeof window !== 'undefined' ? window : globalThis);