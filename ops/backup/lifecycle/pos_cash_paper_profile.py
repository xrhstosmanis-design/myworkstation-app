"""Add the same reviewed POS cash photo table definitions used by the app."""
import copy
import json
from pathlib import Path

SUFFIX = '__POS_CASH_PAPERS_V1'


def pos_cash_paper_manifest(base):
    if not base.get('id') or 'purpose' in base or base['id'].endswith(SUFFIX):
        raise ValueError('Invalid POS cash paper lifecycle profile')
    definition = json.loads((Path(__file__).parent / 'pos-cash-paper-definition.proposed.json').read_text())
    result = copy.deepcopy(base)
    catalogue = definition['reportsOnlyProductionCatalogue']
    if base['id'] == catalogue['sourceId']:
        if base.get('executionDisabled') is not True:
            raise ValueError('Production catalogue requires the reports-only profile')
        for guard in catalogue['updatedGuards']:
            table = next(table for table in result['tables'] if table['name'] == guard['table'])
            trigger = next(trigger for trigger in table.get('existingTriggers', []) if trigger['name'] == guard['name'])
            if trigger.get('bodySha256') != guard['prior']:
                raise ValueError('Production catalogue source trigger differs')
            trigger['bodySha256'] = guard['current']
        column = catalogue['dispatchNoteColumn']
        if any(existing[0] == column[0] for existing in result['knownColumns']['DispatchNote']):
            raise ValueError('DispatchNote supplier column already declared')
        result['knownColumns']['DispatchNote'].append(column)
        result['reviewedColumns'].append('DispatchNote.supplierId')
        for table in catalogue['tables']:
            name = table['name']
            if name in result['knownTables'] or name in result['knownColumns'] or any(row['name'] == name for row in result['tables']):
                raise ValueError('Existing operational table already declared')
            result['knownTables'].append(name)
            result['knownColumns'][name] = table['columns']
            result['reviewedColumns'].extend(name + '.' + column[0] for column in table['columns'])
    result['id'] += SUFFIX
    for table in definition['tables']:
        name = table['name']
        if name in result['knownTables'] or name in result['knownColumns'] or any(row['name'] == name for row in result['tables']):
            raise ValueError('Invalid POS cash paper lifecycle profile')
        result['knownTables'].append(name)
        result['knownColumns'][name] = table['columns']
        result['tables'].append({key: table[key] for key in ('name', 'owner', 'reset')})
        result['reviewedColumns'].extend(table['reviewedColumns'])
    return result
