import React, { useMemo } from 'react';
import { DataSet } from 'choerodon-ui/pro';
import FormPro from '../../../../components/FormPro';
import { useComputed, observer } from 'mobx-react-lite';
import useStatusVisible from '../useStatusVisible';

interface EvaluationInfoProps {
  dataSet: DataSet;
  type: string;
}

const EvaluationInfo: React.FC<EvaluationInfoProps> = ({ dataSet, type }) => {
  const isView = type === 'view' || type === 'readOnly' || type === 'change';
  const showApprovalNote = useComputed(() => {
    if (type === 'submit' || isView) return true;
    const { current } = dataSet;
    if (current) {
      return current.get('nominationStatus') === 'TO_BE_RELEASED';
    }
    return false;
  }, [dataSet, type]);
  const readOnly = type !== 'edit';
  const allReadOnly = ['view', 'readOnly', 'pendingReview', 'change'].includes(type);
  // 「状态」与列表页同一套规则：当前角色不在值集 SCUX_TWNF_SUP_STATUS_VIEW 里就不展示
  const statusVisible = useStatusVisible();

  const fields = useMemo(() => {
    const baseFields = [
      { name: 'nominationNum', _type: 'TextField', disabled: true },
      statusVisible && { name: 'nominationStatusMeaning', _type: 'TextField', disabled: true },
      { name: 'creationDate', _type: 'DateTimePicker', disabled: true },
      { name: 'createdByName', _type: 'TextField', disabled: true },
      { name: 'positionLov', _type: 'Lov', disabled: readOnly },
      { name: 'technicalPersonName', _type: 'TextField', disabled: true },
      // { name: 'bidDirectorName', _type: 'TextField', disabled: true, label: '入围负责人' },
      { name: 'financePersonLov', _type: 'Lov', disabled: readOnly },
      { name: 'supManagerPersonLov', _type: 'Lov', disabled: readOnly },
      // 职能部门负责人：提交态可编辑，查看态只读展示
      (type === 'submit' || isView) && {
        name: 'functionalHeadUserLov',
        _type: 'Lov',
        disabled: type !== 'submit',
      },
      { name: 'caseRequirementCount', _type: 'NumberField', disabled: readOnly },
      { name: 'warrantyPolicy', _type: 'TextField', disabled: readOnly },
      showApprovalNote && { name: 'submitDesc', newLine: true, _type: 'TextArea', disabled: type !== 'submit', required: type === 'submit', colSpan: 3 },
      isView && { name: 'fbcNumber', _type: 'TextField', disabled: true, colSpan: 1,
        renderer: ({ value, dataSet: ds }: any) => {
          const url = ds?.current?.get('fbcUrl');
          if (url) return <a href={url} target="_blank" rel="noopener noreferrer">{value}</a>;
          return value;
        },
      },
      isView && { name: 'fbcUrl', _type: 'TextField', disabled: true },
      { name: 'nominationAttachmentUuid', newLine: true, disabled: readOnly, _type: 'Attachment', colSpan: 3 },
    ].filter(Boolean);
    return baseFields;
  }, [readOnly, showApprovalNote, isView, type, statusVisible]);

  return (
    <FormPro
      dataSet={dataSet}
      columns={3}
      fields={fields}
      readOnly={allReadOnly}
    />
  );
};

export default observer(EvaluationInfo);
