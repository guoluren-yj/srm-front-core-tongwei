import React, { useMemo, useContext, useEffect } from 'react';
import { observer } from 'mobx-react';
import { runInAction } from 'mobx';
import { isEmpty, noop } from 'lodash';

import { Alert } from 'choerodon-ui';
import { Table, Lov, IntlField, Attachment } from 'choerodon-ui/pro';
import intl from 'utils/intl';
import notification from 'utils/notification';

import Store from '../store/index';
import Style from '../../index.less';

// 仅当附件类型为合同模板时，attributeLongtext9 字段可选择
const isContractTemplateAttachmentType = (attachmentType) => {
  const uniqueKey =
    attachmentType && typeof attachmentType === 'object'
      ? attachmentType.uniqueKey
      : attachmentType;
  return (
    uniqueKey ===
    'SSRC.BID_HALL.NEW_EDIT.RFQ_ATTACHMENT_FORM|ssrc_rfx_header|attributeLongtext12'
  );
};

const AttachmentRequirements = (props) => {
  const { setPageLoading = noop, initQuery = noop } = props;
  const {
    commonDs: { attachRequirementDs },
    getCustomizeUnitCode,
    customizeTable = noop,
  } = useContext(Store);

  useEffect(() => {
    // eslint-disable-next-line no-unused-expressions
    attachRequirementDs?.query();
  }, []);

  // change attachment type
  const handleChangeAttachmentType = (value, record) => {
    const { sourceNode, sourceNodeMeaning } = value || {};
    record.set({
      sourceNode,
      sourceNodeMeaning,
    });
    // 修改后附件类型不是合同模板时，清空 attributeLongtext9
    if (!isContractTemplateAttachmentType(value) && record.getField('attributeLongtext9')) {
      record.set('attributeLongtext9', null);
    }
  };

  // change file management
  const handleChangeFileManageId = (value, record) => {
    const tls = record?.get('_tls');
    const { remark, _tls = {} } = value || {};
    record.set({
      remark,
      _tls: {
        ...(tls || {}),
        ...(_tls || {}),
      },
    });
    if (!value) {
      record.set({
        editableFlag: 0,
      });
    }
  };

  // change attachment
  const onAttachmentsChange = (file, record) => {
    if (!file?.length) {
      record.set('attachmentUuid', null);
    }
  };

  // 附件上传前限制
  const beforeUpload = (attachment) => {
    if (attachment && attachment.ext && ['doc', 'docx'].includes(attachment.ext.toLowerCase())) {
      return true;
    }
    notification.error({
      message: intl.get('scux.bidAttachment.view.message.supportDoc').d('仅支持上传.docx格式文件'),
    });
    return false;
  };

  // table columns
  const columns = useMemo(() => [
    {
      name: 'attachmentType',
      editor: (record) => {
        return (
          <Lov
            record={record}
            name="attachmentType"
            onChange={(value) => handleChangeAttachmentType(value, record)}
          />
        );
      },
    },
    {
      name: 'attachmentUuid',
      editor: (record) => (
        <Attachment
          record={record}
          name="attachmentUuid"
          viewMode="popup"
          funcType="link"
          // multiple={false}
          labelLayout="float"
          // beforeUpload={beforeUpload}
          onAttachmentsChange={(file) => onAttachmentsChange(file, record)}
        />
      ),
    },
    {
      name: 'fileManageId',
      editor: (record) => {
        return (
          <Lov
            record={record}
            name="fileManageId"
            onChange={(value) => handleChangeFileManageId(value, record)}
          />
        );
      },
    },
    {
      name: 'editableFlag',
      editor: true,
    },
    {
      name: 'remark',
      editor: (record) => <IntlField record={record} name="remark" />,
    },
    {
      name: 'requiredFlag',
      editor: true,
    },
    { name: 'sourceNodeMeaning' },
  ]);

  // batch delete
  const handleBatchDeleteAttachment = () => {
    const selectedRecords = attachRequirementDs?.selected || [];
    const addRecords = selectedRecords?.filter((r) => r.status === 'add') || [];
    const oldRecords = selectedRecords?.filter((r) => r.get('templateAttachmentId')) || [];

    // 删除新增数据
    attachRequirementDs.remove(addRecords);

    if (!isEmpty(oldRecords)) {
      setPageLoading(true);
      // 删除线上数据
      attachRequirementDs
        .delete(oldRecords, {
          title: intl.get(`hzero.common.message.confirm.title`).d('提示'),
          children: intl
            .get('hzero.c7nProUI.DataSet.delete_selected_row_confirm')
            .d('确认删除选中行？'),
        })
        .then(() => {
          initQuery().finally(() => setPageLoading(false));
        })
        .catch(() => setPageLoading(false));
    }
  };

  // table buttons
  const buttons = useMemo(() => ['add', ['delete', { onClick: handleBatchDeleteAttachment }]], [
    handleBatchDeleteAttachment,
  ]);

  return (
    <>
      <div className={Style['attachment-requirement-alert']}>
        <Alert
          showIcon
          message={intl
            .get('ssrc.sourceTemplate.view.message.attachmentRequirementsTips')
            .d('提示：模板附件支持上传本地文件或选择招标文件配置的模板，二种方式仅可选择其一。')}
          type="info"
          iconType="help"
          closable
          banner
          style={{ alignItems: 'center', marginBottom: '16px' }}
        />
      </div>
      {customizeTable(
        {
          code: getCustomizeUnitCode('attachmentRequirements'),
          dataSet: attachRequirementDs,
          // 个性化处理完成后再包装 attributeLongtext9 的 disabled，保留原有禁用逻辑
          afterCustomizeDs: (_, dataSet) => {
            const field = dataSet.getField('attributeLongtext9');
            if (!field || field.__contractTemplateDisabledPatched) return;
            const dynamicProps = field.get('dynamicProps') || {};
            const oldDisabled = dynamicProps.disabled;
            const oldDisabledProp = field.get('disabled');
            runInAction(() => {
              field.set('dynamicProps', {
                ...dynamicProps,
                disabled: (ctx) => {
                  const attachmentType = ctx.record?.get('attachmentType');
                  // 仅当附件类型为合同模板时才可选择
                  if (!isContractTemplateAttachmentType(attachmentType)) return true;
                  if (typeof oldDisabled === 'function') return oldDisabled(ctx);
                  return oldDisabled ?? oldDisabledProp ?? false;
                },
              });
            });
            field.__contractTemplateDisabledPatched = true;
          },
        },
        <Table dataSet={attachRequirementDs} columns={columns} buttons={buttons} />
      )}
    </>
  );
};

export default observer(AttachmentRequirements);
