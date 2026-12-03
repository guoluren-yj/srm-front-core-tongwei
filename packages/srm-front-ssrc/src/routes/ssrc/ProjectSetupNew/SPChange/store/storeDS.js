import intl from 'utils/intl';
import { PRIVATE_BUCKET, SRM_SSRC } from '_utils/config';
import { getCurrentOrganizationId, getDateTimeFormat, getDateFormat } from 'utils/utils';
import { EMAIL, NOT_CHINA_PHONE, PHONE } from 'utils/regExp';
import { isNil, isEmpty, isArray } from 'lodash';
import { math } from 'choerodon-ui/dataset';
import moment from 'moment';

import { getQtyName, getUomName } from '@/utils/utils';

/**
 * 请求API前缀
 * @type {string}
 */
const prefix = `${SRM_SSRC}/v1`;

// 基础信息字段
const getBaseInfoDSFields = () => {
  return [
    {
      label: intl
        .get('ssrc.projectSetup.model.spChange.baseInfo.sourceProjectNum')
        .d('寻源项目编号'),
      name: 'sourceProjectNum',
      required: true,
      format: 'uppercase',
    },
    {
      label: intl
        .get('ssrc.projectSetup.model.spChange.baseInfo.sourceProjectName')
        .d('寻源项目名称'),
      name: 'sourceProjectName',
      required: true,
      type: 'intl',
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.budgetAmount').d('预算金额'),
      name: 'budgetAmount',
      type: 'number',
      min: 0,
      max: '99999999999999999999',
      required: true,
      step: 0,
    },
    {
      label: intl.get(`ssrc.inquiryHall.model.inquiryHall.totalEstimatedAmount`).d('预估金额'),
      name: 'totalEstimatedAmount',
      type: 'number',
      min: 0,
      max: '99999999999999999999',
      disabled: true,
      step: 0,
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.estimatedDate').d('预计完成日期'),
      name: 'estimatedDate',
      type: 'date',
      min: new Date(),
      format: getDateFormat(),
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.sourceDate').d('寻源时间'),
      name: 'sourceDate',
      type: 'dateTime',
      format: getDateTimeFormat(),
    },
    {
      label: intl.get(`ssrc.sourceTemplate.model.template.subjectMatterRule`).d('标的规则'),
      name: 'subjectMatterRule',
      lookupCode: 'SSRC.SUBJECT_MATTER_RULE',
    },
    {
      label: intl.get(`ssrc.projectSetup.model.projectSetup.prejectRemark`).d('项目说明'),
      name: 'sourceProjectRemark',
      required: true,
      maxLength: 1000,
    },
  ];
};

// 节点顺序归一化：优先按数值比较，非纯数值时退化为字符串比较
const getNodeOrderKey = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isNaN(n) ? String(v) : n;
};

// 判断节点 a 的顺序是否晚于节点 b（晚于 → 属于 b 的后续节点）
const isLaterNodeOrder = (a, b) => {
  const ka = getNodeOrderKey(a);
  const kb = getNodeOrderKey(b);
  if (ka === null || kb === null) return false;
  if (typeof ka === 'number' && typeof kb === 'number') return ka > kb;
  return String(ka).localeCompare(String(kb)) > 0;
};

// 计算某节点计划完成时间的合法下限（与选择器的限制保持一致）：
// - 首个节点（nodeOrder 最小）不能早于今天
// - 后续节点不能早于上一节点所有记录中最早的 planFinishDate
// 顺序缺失、自身无 nodeOrder 或上一节点未填日期时返回 null（不限制）
const getPlanFinishDateMin = (record) => {
  const dataSet = record?.dataSet;
  const allRecords = dataSet?.records || [];
  const currentOrder = getNodeOrderKey(record?.get('nodeOrder'));
  if (currentOrder === null) return null;
  const uniqueOrders = Array.from(
    new Set(allRecords.map((r) => getNodeOrderKey(r.get('nodeOrder'))).filter((k) => k !== null))
  );
  if (uniqueOrders.length === 0) return null;
  const numericOnly = uniqueOrders.every((o) => typeof o === 'number');
  const sortedOrders = [...uniqueOrders].sort((a, b) =>
    numericOnly ? a - b : String(a).localeCompare(String(b))
  );
  const index = sortedOrders.findIndex((o) => o === currentOrder);
  // 首个节点：不能早于今天
  if (index === 0) {
    return moment().startOf('day');
  }
  if (index === -1) return null;
  // 后续节点：上一节点多条数据取最前面的日期（最早）
  const prevOrder = sortedOrders[index - 1];
  const prevDates = allRecords
    .filter((r) => getNodeOrderKey(r.get('nodeOrder')) === prevOrder)
    .map((r) => r.get('planFinishDate'))
    .filter((d) => moment(d).isValid())
    .map((d) => moment(d));
  if (prevDates.length === 0) return null;
  return prevDates.reduce((min, d) => (d.isBefore(min) ? d : min));
};

// 招标计划 - 招标节点
const bidPlanNodeDS = () => {
  return {
    primaryKey: 'nodeId',
    autoQuery: false,
    selection: false,
    paging: false,
    forceValidate: true,
    events: {
      update: ({ dataSet, record, name }) => {
        // 上一节点改变了计划完成时间时，不再清空后续节点时间；
        // 后续节点时间早于前节点的，触发其自身校验标红，时间合规的保持不变、不清空
        if (name !== 'planFinishDate') return;
        // 加载/回显数据触发的 set 不算用户改动，跳过，避免把已保存的时间清掉
        if (!['add', 'update'].includes(record.status)) return;
        const changedOrder = record.get('nodeOrder');
        if (getNodeOrderKey(changedOrder) === null) return;
        dataSet.records.forEach((r) => {
          if (r === record || r.status === 'delete') return;
          if (!isLaterNodeOrder(r.get('nodeOrder'), changedOrder)) return;
          if (!r.get('planFinishDate')) return;
          // 触发一次行校验：若时间早于前节点则由 planFinishDate 校验标红，否则保持不变
          r.validate().catch(() => {});
        });
      },
    },
    fields: [
      {
        name: 'nodeName',
        label: intl.get(`scux.bidPlanDetail.model.twnf.processNode.nodeName`).d('节点名称'),
      },
      {
        name: 'nodeOrder',
        label: intl.get(`scux.bidPlanDetail.model.twnf.processNode.nodeOrder`).d('节点顺序'),
        lookupCode: 'NODE_ORDER',
      },
      {
        name: 'userInCharge',
        label: intl.get(`scux.bidPlanDetail.model.twnf.processNode.userInCharge`).d('负责人'),
        type: "object",
        lovCode: 'SCUX.HPFM.TW.BATCH.EMPLOYEE',
        required: true,
        multiple: true,
        valueField: 'employeeId',
        textField: 'name',
        transformRequest: (value) => (isArray(value) ? value.map(v => v.employeeId).join(',') : value),
        transformResponse(value, object) {
          const valueArr = value ? value.split(',') : null;
          const valueMeaningArr = value ? (object.userInChargeMeaning || '').split(',') : null;
          return valueArr ? valueArr.map((v, i) => ({
            employeeId: Number(v),
            name: valueMeaningArr[i] || v,
          })) : null;
        },
      },
      {
        name: 'planFinishDate',
        label: intl.get('scux.bidPlanDetail.model.twnf.processNode.planFinishDate').d('计划完成时间'),
        type: "date",
        dynamicProps: {
          // 通威二开 - 已有实际完成时间（finishedDate）的节点，计划完成时间不可编辑，不做必填校验
          required: ({ record }) => !record.get('finishedDate'),
        },
        validator: (value, _name, record) => {
          // 通威二开 - 计划完成时间不可编辑（节点已完成）的行不校验日期
          if (record.get('finishedDate')) {
            return true;
          }
          if (!value) {
            return;
          }
          const minDate = getPlanFinishDateMin(record);
          if (!minDate) {
            return;
          }
          if (moment(value).isBefore(minDate, 'day')) {
            return intl
              .get('scux.bidPlanDetail.model.twnf.processNode.planFinishDateBeforePrev')
              .d('计划完成时间不能早于其前序节点（首个节点不能早于今天）');
          }
          return true;
        },
      },
      {
        name: 'adjustFlag',
        label: intl.get('scux.bidPlanDetail.model.twnf.processNode.adjustFlag').d('计划调整记录'),
      },
      {
        name: 'limitDays',
        label: intl.get('scux.bidPlanDetail.model.twnf.processNode.limitDays').d('工作时限（天）'),
      },
      {
        name: 'finishedDate',
        label: intl.get('scux.bidPlanDetail.model.twnf.processNode.finishedDate').d('实际完成时间'),
        type: "date",
      },
      {
        name: 'differDays',
        label: intl.get('scux.bidPlanDetail.model.twnf.processNode.differDays').d('时间差异（天）'),
      },
      {
        name: 'remark',
        label: intl.get('scux.bidPlanDetail.model.twnf.processNode.remark').d('备注'),
      },
    ],
  };
};

// 采购组织及人员字段
const getPurAndOrgFields = (payload) => {
  const { sourceFrom } = payload || {};
  return [
    {
      label: intl.get(`ssrc.common.company`).d('公司'),
      name: 'companyId',
      lovCode: 'SPFM.USER_AUTHORITY_COMPANY',
      type: 'object',
      required: true,
      textField: 'companyName',
      valueField: 'companyId',
      transformRequest: (value = {}) => value?.companyId || null,
      transformResponse: (value, data) => {
        return value ? { companyId: value, companyName: data?.companyName } : null;
      },
    },
    {
      name: 'companyName',
      bind: 'companyId.companyName',
    },
    {
      label: intl
        .get('ssrc.projectSetup.model.spChange.purOrganizationAndStaff.unitName')
        .d('需求部门'),
      name: 'unitId',
      lovCode: 'SSRC.DEMAND.UNIT',
      type: 'object',
      textField: 'unitName',
      valueField: 'unitId',
      lovPara: {
        sourceFrom,
        tenantId: getCurrentOrganizationId(),
      },
      transformRequest: (value = {}) => value?.unitId || null,
      transformResponse: (value, data) => {
        return value ? { unitId: value, unitName: data?.unitName } : null;
      },
    },
    {
      name: 'unitName',
      bind: 'unitId.unitName',
    },
    {
      label: intl.get(`ssrc.projectSetup.model.projectSetup.creator`).d('创建人'),
      name: 'createdByName',
      disabled: true,
    },
    {
      label: intl
        .get('ssrc.projectSetup.model.spChange.purOrganizationAndStaff.purOrganizationName')
        .d('采购组织'),
      name: 'purOrganizationId',
      lovCode: 'SPFM.USER_AUTH.PURORG',
      type: 'object',
      textField: 'organizationName',
      valueField: 'purchaseOrgId',
      transformRequest: (value = {}) => value?.purchaseOrgId || null,
      transformResponse: (value, data) => {
        return value ? { purchaseOrgId: value, organizationName: data?.purOrganizationName } : null;
      },
    },
    {
      name: 'purOrganizationName',
      bind: 'purOrganizationId.organizationName',
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.purchaseLov').d('采购员'),
      name: 'purchaserId',
      lovCode: 'SPFM.USER_AUTH.PURCHASE_AGENT',
      type: 'object',
      textField: 'purchaseAgentName',
      valueField: 'purchaseAgentId',
      transformRequest: (value = {}) => value?.purchaseAgentId || null,
      transformResponse: (value, data) => {
        return value ? { purchaseAgentId: value, purchaseAgentName: data?.purchaserName } : null;
      },
    },
    {
      name: 'purchaserName',
      bind: 'purchaserId.purchaseAgentName',
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.purchaseCont').d('采购联系人'),
      name: 'contactUserId',
      lovCode: 'HIAM.PUBLIC.TENANT.USER', // todo: 临时替换不脱敏值集，后续需要整改
      type: 'object',
      required: true,
      textField: 'realName',
      valueField: 'id',
      transformRequest: (value = {}) => value?.id || null,
      transformResponse: (value, data) => {
        return value ? { id: value, realName: data?.purAgent } : null;
      },
    },
    {
      name: 'purAgent',
      bind: 'contactUserId.realName',
    },
    {
      label: intl.get(`ssrc.projectSetup.model.projectSetup.contactMobilephone`).d('联系人电话'),
      name: 'contactMobilephone',
      // required: true,
      type: 'tel',
      regionField: 'internationalTelCode',
      validator: (value, _, record) => {
        const validateType = record.get('internationalTelCode') === '+86' ? PHONE : NOT_CHINA_PHONE;
        if (value && !validateType.test(record.get('contactMobilephone'))) {
          return intl.get('ssrc.common.validation.phoneForma').d('电话格式不正确');
        }
        return true;
      },
    },
    {
      name: 'internationalTelCode',
      lookupCode: 'HPFM.IDD',
      required: true,
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.contactMail').d('联系人邮箱'),
      name: 'contactMail',
      // required: true,
      validator: (value, _, record) => {
        if (value && !EMAIL.test(record.get('contactMail'))) {
          return intl.get('hzero.common.validation.email').d('邮箱格式不正确');
        }
        return true;
      },
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.projectMember').d('项目成员'),
      name: 'sourceMember',
      lovCode: 'SSRC.PROJECT.TENANT.USER',
      type: 'object',
      textField: 'realName',
      valueField: 'id',
      multiple: true,
      transformRequest: (value = {}) => (value && value.map((item) => item.id).join(',')) || null,
      transformResponse: (value, data) => {
        const sourceMemberIdList = value?.split(',') || [];
        const sourceMemberNameList = data?.sourceMemberMeaning?.split('/') || [];
        return value
          ? sourceMemberIdList.map((id, index) => ({
            id: math.isBigNumber(id) ? id : Number(id),
            realName: sourceMemberNameList[index],
          }))
          : null;
      },
    },
  ];
};

// 寻源要求字段
const getSourceDemandFields = (payload) => {
  const { sourceFrom } = payload || {};
  return [
    {
      label: intl.get('ssrc.inquiryHall.model.inquiryHall.sourcingCategory').d('寻源类别'),
      name: 'secondarySourceCategory',
      lookupCode: 'SSRC.SECONDARY_SOURCE_CATEGORY',
      required: true,
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.RFXNodeConfig').d('RFX节点配置'),
      name: 'sourceConfig',
      lookupCode: 'SSRC.SOURCE_PROJECT_RFX_CONFIG',
    },
    {
      label: intl.get(`ssrc.projectSetup.model.projectSetup.sourceRequest`).d('寻源方法'),
      name: 'sourceRequest',
      lookupCode: 'SSRC.PROJECT_SOURCE_REQUEST',
    },
    {
      label: intl.get(`ssrc.common.currencyCode`).d('币种'),
      name: 'currencyCode',
      lovCode: 'SMDM.EXCHANGE_RATE.CURRENCY',
      type: 'object',
      textField: 'currencyCode',
      required: true,
      transformRequest: (value = {}) => value?.currencyCode || null,
      transformResponse: (value, data) => {
        return value ? { currencyCode: data?.currencyCode } : null;
      },
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.paymentType').d('付款方式'),
      name: 'paymentTypeId',
      lovCode: 'SMDM.PAYMENTTYPE',
      type: 'object',
      textField: 'typeName',
      valueField: 'typeId',
      lovPara: {
        sourceFrom,
        tenantId: getCurrentOrganizationId(),
      },
      transformRequest: (value = {}) => value?.typeId || null,
      transformResponse: (value, data) => {
        return value ? { typeId: value, typeName: data?.paymentTypeName } : null;
      },
    },
    {
      name: 'paymentTypeName',
      bind: 'paymentTypeId.typeName',
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.paymentTerm').d('付款条款'),
      name: 'paymentTermId',
      lovCode: 'SMDM.PAYMENT.TERM',
      type: 'object',
      textField: 'termName',
      valueField: 'termId',
      lovPara: {
        enabledFlag: 1,
      },
      transformRequest: (value = {}) => value?.termId || null,
      transformResponse: (value, data) => {
        return value ? { termId: value, termName: data?.paymentTermName } : null;
      },
    },
    {
      name: 'paymentTermName',
      bind: 'paymentTermId.termName',
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.depositAmount').d('保证金'),
      name: 'depositAmount',
      type: 'number',
      min: 0,
      max: '99999999999999999999',
      step: 0,
    },
    {
      label: intl.get('ssrc.projectSetup.model.projectSetup.evaluatMethod').d('评标办法'),
      name: 'methodId',
      type: 'object',
      lovCode: 'SSRC.BID_EVAL_METHOD',
      textField: 'evalMethodName',
      valueField: 'evalMethodId',
      lovPara: {
        sourceFrom,
        tenantId: getCurrentOrganizationId(),
        enabledFlag: 1, // 仅仅查启用的
      },
      transformRequest: (value = {}) => value?.evalMethodId || null,
      transformResponse: (value, data) => {
        return value ? { evalMethodId: value, evalMethodName: data?.evalMethodName } : null;
      },
    },
    {
      name: 'evalMethodName',
      bind: 'methodId.evalMethodName',
    },
    {
      label: intl.get(`ssrc.projectSetup.model.projectSetup.methodRemark`).d('评标办法说明'),
      name: 'methodRemark',
      maxLength: 500,
    },
  ];
};

// 附件字段
const getAttachmentFields = () => [
  {
    label: intl.get('ssrc.common.model.common.attachment').d('附件'),
    name: 'sourceProjectAttachmentUuid',
    type: 'attachment',
    bucketName: PRIVATE_BUCKET,
    bucketDirectory: 'ssrc-bid-projectsetup',
  },
];

// 寻源方式字段
const getSourceMethodFields = () => [
  {
    label: intl.get(`ssrc.inquiryHall.model.inquiryHall.sourcingApproach`).d('寻源方式'),
    name: 'sourceMethod',
    required: true,
    type: 'string',
    lookupCode: 'SSRC.SOURCE_METHOD',
    dynamicProps: {
      help: ({ record }) =>
        ['OPEN', 'ALL_OPEN'].includes(record.get('sourceMethod'))
          ? intl
            .get('ssrc.common.validate.sourceMethod')
            .d(
              '为保护您的个人信息，建议使用您的商务联系方式（如办公电话、商业邮箱，办公室地址等），而非私人联系信息。'
            )
          : null,
    },
  },
];

// 头信息ds
const headerDS = (payload) => {
  const { sourceProjectId, customizeUnitCode, remote } = payload || {};
  const fields = [
    ...getBaseInfoDSFields(),
    ...getPurAndOrgFields(payload),
    ...getSourceDemandFields(payload),
    ...getAttachmentFields(),
    ...getSourceMethodFields(),
  ];
  const remoteHeaderFields = remote
    ? remote.process(
      'SSRC_PROJECTSETUP_SP_CHANGE_PROCESS_SET_HEADER_CUX_FIELD',
      fields
    )
    : fields;
  return {
    dataToJSON: 'all',
    fields: remoteHeaderFields,
    transport: {
      read: () => {
        return {
          url: `${prefix}/${getCurrentOrganizationId()}/source-projects/${sourceProjectId}`,
          method: 'GET',
          data: {
            customizeUnitCode,
          },
        };
      },
    },
  };
};

// 物料信息-标的物ds
const itemLineDS = (payload) => {
  const { remote, sourceProjectId, customizeUnitCode, headerDs } = payload || {};
  const dsProps = {
    primaryKey: 'projectLineItemId',
    selection: 'multiple',
    cacheModified: true,
    pageSize: 10,
    dataToJSON: 'all',
    fields: [
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.lineNo.`).d('行号'),
        name: 'projectLineItemNum',
      },
      {
        label: intl.get('ssrc.inquiryHall.model.inquiryHall.docFlow').d('单据流'),
        name: 'docFlow',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.businessUnit`).d('业务实体'),
        name: 'ouId',
        lovCode: 'SPFM.USER_AUTH.OU',
        type: 'object',
        textField: 'ouName',
        valueField: 'ouId',
        transformRequest: (value = {}) => value?.ouId || null,
        transformResponse: (value, data) => {
          return value ? { ouId: value, ouName: data?.ouName } : null;
        },
        dynamicProps: {
          disabled({ record }) {
            return record.get('prNum');
          },
        },
      },
      {
        name: 'ouName',
        bind: 'ouId.ouName',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.invOrganizationName`).d('库存组织'),
        name: 'invOrganizationId',
        lovCode: 'HPFM.INV_ORG',
        type: 'object',
        textField: 'organizationName',
        valueField: 'organizationId',
        dynamicProps: {
          disabled({ record }) {
            return !record.get('ouId') || record.get('prNum');
          },
          lovPara({ record }) {
            return {
              ouId: record.get('ouId')?.ouId,
              enabledFlag: 1,
              organizationId: getCurrentOrganizationId(),
            };
          },
        },
        transformRequest: (value = {}) => value?.organizationId || null,
        transformResponse: (value, data) => {
          return value
            ? { organizationId: value, organizationName: data?.invOrganizationName }
            : null;
        },
      },
      {
        name: 'invOrganizationName',
        bind: 'invOrganizationId.organizationName',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.itemCode`).d('物料编码'),
        name: 'itemId',
        type: 'object',
        textField: 'itemCode',
        valueField: 'itemId',
        lovCode: 'SSRC.NEW_CUSTOMER_ITEM',
        dynamicProps: {
          disabled({ record }) {
            return record.get('prNum');
          },
          lovPara({ record }) {
            const { invOrganizationId, itemCategoryId, ouId } = record.get([
              'invOrganizationId',
              'itemCategoryId',
              'ouId',
            ]);
            return {
              invOrganizationId: invOrganizationId?.organizationId,
              itemCategoryId: itemCategoryId?.categoryId,
              ouId: ouId?.ouId,
              companyId: headerDs?.current?.get('companyId')?.companyId,
            };
          },
        },
        transformRequest: (value = {}) => value?.itemId || null,
        transformResponse: (value, data) => {
          return value
            ? { itemId: value, itemCode: data?.itemCode, itemName: data?.itemName }
            : null;
        },
      },
      {
        name: 'itemCode',
        bind: 'itemId.itemCode',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.itemName`).d('物料名称'),
        name: 'itemName',
        required: true,
        dynamicProps: {
          disabled({ record }) {
            return record.get('prNum') || !!record.get('itemId')?.itemId;
          },
        },
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.itemCategory`).d('物料类别'),
        name: 'itemCategoryId',
        type: 'object',
        lovCode: 'SMDM.CATEGORY.LEVEL_CONTROL_TREE',
        textField: 'categoryName',
        valueField: 'categoryId',
        optionsProps: {
          paging: 'server',
          idField: 'categoryId',
          parentField: 'parentCategoryId',
          record: {
            dynamicProps: {
              selectable: (record) => record.get('isCheck') !== false,
            },
          },
        },
        dynamicProps: {
          disabled({ record }) {
            return record.get('prNum');
          },
          lovPara({ record }) {
            return {
              tenantId: getCurrentOrganizationId(),
              itemId: record.get('itemId')?.itemId,
              businessObjectCode: 'SRM_C_SRM_SSRC_SOURCE_PROJECT',
            };
          },
        },
        transformRequest: (value = {}) => value?.categoryId || null,
        transformResponse: (value, data) => {
          return value ? { categoryId: value, categoryName: data?.itemCategoryName } : null;
        },
      },
      {
        name: 'itemCategoryName',
        bind: 'itemCategoryId.categoryName',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.specifications`).d('规格'),
        name: 'specifications',
      },
      {
        label: intl.get(`ssrc.common.model.common.model`).d('型号'),
        name: 'model',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.quantity`).d('需求数量'),
        name: 'secondaryQuantity',
        type: 'number',
        min: 0,
        max: '99999999999999999999',
        step: 0,
        dynamicProps: {
          required({ dataSet }) {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return doubleUnitFlag;
          },
        },
      },
      {
        name: 'requiredQuantity',
        type: 'number',
        min: 0,
        max: '99999999999999999999',
        step: 0,
        dynamicProps: {
          label: ({ dataSet }) => {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return getQtyName(doubleUnitFlag);
          },
          required({ dataSet }) {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return !doubleUnitFlag;
          },
          disabled({ dataSet }) {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return doubleUnitFlag;
          },
        },
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.unit`).d('单位'),
        name: 'secondaryUomId',
        type: 'object',
        textField: 'uomName',
        valueField: 'uomId',
        dynamicProps: {
          disabled({ record }) {
            return record.get('prNum');
          },
          lovPara({ record, dataSet }) {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return doubleUnitFlag && record.get('itemId')?.itemId
              ? {
                itemId: record.get('itemId')?.itemId,
                primaryUomId: record.get('uomId')?.uomId,
              }
              : {};
          },
          lovCode({ record, dataSet }) {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return doubleUnitFlag && record.get('itemId')?.itemId
              ? 'SMDM_ITEM_ORG_UOM'
              : 'SSRC.UOM';
          },
          required({ dataSet }) {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return doubleUnitFlag;
          },
        },
        transformRequest: (value = {}) => value?.uomId || null,
        transformResponse: (value, data) => {
          return value ? { uomId: value, uomName: data?.secondaryUomName } : null;
        },
      },
      {
        name: 'secondaryUomName',
        bind: 'secondaryUomId.uomName',
      },
      {
        name: 'secondaryUomCode',
        bind: 'secondaryUomId.uomCode',
      },
      {
        name: 'uomId',
        type: 'object',
        lovCode: 'SSRC.UOM',
        textField: 'uomName',
        valueField: 'uomId',
        dynamicProps: {
          label: ({ dataSet }) => {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return getUomName(doubleUnitFlag);
          },
          disabled({ record, dataSet }) {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return doubleUnitFlag || record.get('prNum');
          },
          required({ dataSet }) {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return !doubleUnitFlag;
          },
        },
        transformRequest: (value = {}) => value?.uomId || null,
        transformResponse: (value, data) => {
          return value ? { uomId: value, uomName: data?.uomName, uomCode: data?.uomCode } : null;
        },
      },
      {
        name: 'uomCode',
        bind: 'uomId.uomCode',
      },
      {
        name: 'uomName',
        bind: 'uomId.uomName',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.priceQuantity`).d('价格批量'),
        name: 'priceBatch',
        type: 'number',
        max: '99999999999999999999',
        step: 0,
        validator: (value) => {
          if (!isNil(value) && value <= 0) {
            return intl.get('ssrc.common.pleaseEnterGreatThanZeroNumber').d('请输入大于0的数值');
          }
          return true;
        },
        transformResponse: (value) => {
          return value ?? 1;
        },
        dynamicProps: {
          required({ dataSet, record }) {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            const { itemId, secondaryUomId, uomId } = record.get([
              'itemId',
              'secondaryUomId',
              'uomId',
            ]);
            return !(
              doubleUnitFlag &&
              itemId?.itemId &&
              secondaryUomId?.uomId &&
              uomId?.uomId !== secondaryUomId?.uomId
            );
          },
          disabled({ dataSet, record }) {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            const { itemId, secondaryUomId, uomId } = record.get([
              'itemId',
              'secondaryUomId',
              'uomId',
            ]);
            return (
              doubleUnitFlag &&
              itemId?.itemId &&
              secondaryUomId?.uomId &&
              uomId?.uomId !== secondaryUomId?.uomId
            );
          },
        },
      },
      {
        label: intl
          .get(`ssrc.projectSetupApprovalWf.model.approvalWf.itemLineDetail.estimatedUnitPrice`)
          .d('预算单价(元)'),
        name: 'costPrice',
        type: 'number',
        min: '0',
        max: '99999999999999999999',
        step: 0,
      },
      {
        label: intl
          .get(`ssrc.projectSetupApprovalWf.model.approvalWf.itemLineDetail.estimatedUnitAmount`)
          .d('预算行金额(元)'),
        name: 'totalPrice',
        type: 'number',
        // min: '0',
        // max: '99999999999999999999',
      },
      {
        label: intl
          .get(`ssrc.projectSetupApprovalWf.model.approvalWf.estimatedPrice`)
          .d('预估单价'),
        name: 'estimatedPrice',
        // help: intl
        //   .get(`ssrc.common.model.inquiryHall.estimatedSecondaryUnitPrice`)
        //   .d('辅助单位对应的预估单价'),
        type: 'number',
        min: '0',
        max: '99999999999999999999',
      },
      {
        label: intl
          .get(`ssrc.projectSetupApprovalWf.model.approvalWf.estimatedAmount`)
          .d('预估行金额'),
        name: 'estimatedAmount',
        type: 'number',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.quotationTemplate`).d('报价模板'),
        name: 'quotationTemplateId',
        type: 'object',
        lovCode: 'SSRC.QUOTATION_TEMPLATE',
        textField: 'templateName',
        valueField: 'templateId',
        lovPara: {
          tenantId: getCurrentOrganizationId(),
        },
        transformRequest: (value = {}) => value?.templateId || null,
        transformResponse: (value, data) => {
          return value ? { templateId: value, templateName: data?.templateName } : null;
        },
      },
      {
        name: 'templateName',
        bind: 'quotationTemplateId.templateName',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.quotationDetail`).d('报价明细'),
        name: 'quotationDetail',
      },
      {
        label: intl.get(`hzero.common.remark`).d('备注'),
        name: 'itemRemark',
        dynamicProps: {
          disabled({ record }) {
            return record.get('prNum');
          },
        },
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.lineAttachment`).d('行附件'),
        name: 'itemAttachmentUuid',
        type: 'attachment',
        bucketName: PRIVATE_BUCKET,
        bucketDirectory: 'ssrc-rfx-rfxitem',
        dynamicProps: {
          readOnly({ record }) {
            return record.get('prNum');
          },
        },
      },
      {
        label: intl
          .get(`ssrc.projectSetupApprovalWf.model.approvalWf.itemLineDetail.prNum`)
          .d('采购申请号'),
        name: 'prNum',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.prLineNum`).d('采购申请行号'),
        name: 'prDisplayLineNum',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.prRequestedName`).d('申请人'),
        name: 'requestUserId',
        type: 'object',
        lovCode: 'HIAM.TENANT.USER',
        valueField: 'id',
        textField: 'realName',
        lovPara: {
          organizationId: getCurrentOrganizationId(),
        },
        transformRequest: (value = {}) => value?.id || null,
        transformResponse: (value, data) => {
          return value ? { id: value, realName: data?.requestUserName } : null;
        },
        dynamicProps: {
          disabled({ record }) {
            return record.get('prNum');
          },
        },
      },
      {
        name: 'requestUserName',
        bind: 'requestUserId.realName',
      },
      {
        label: intl.get('ssrc.common.model.common.projectTaskNme').d('项目任务名称'),
        name: 'projectTaskId',
        type: 'object',
        lovCode: 'SIEC.PROJECT_TASK_TREE',
        valueField: 'taskId',
        textField: 'taskName',
        lovPara: {
          businessObjectCode: 'SRM_C_SRM_SSRC_SOURCE_PROJECT',
        },
        optionsProps: {
          paging: 'server',
          childrenField: 'children',
          record: {
            dynamicProps: {
              selectable: (record) => record.get('isCheck') !== false,
            },
          },
        },
        transformRequest: (value = {}) => value?.taskId || null,
        transformResponse: (value, data) => {
          return value ? { taskId: value, taskName: data?.projectTaskName } : null;
        },
        dynamicProps: {
          disabled({ record }) {
            return Number(record.get('projectTaskDisableFlag')) === 1;
          },
        },
      },
      {
        name: 'projectTaskName',
        bind: 'projectTaskId.taskName',
      },
      {
        label: intl
          .get(`ssrc.projectSetupApprovalWf.model.approvalWf.itemLineDetail.projectExecutionStatus`)
          .d('立项执行状态'),
        name: 'executingStatusMeaning',
      },
      {
        label: intl
          .get(`ssrc.projectSetupApprovalWf.model.approvalWf.itemLineDetail.quantityOccupied`)
          .d('已占用数量'),
        type: 'number',
        name: 'occupiedQuantity',
      },
      {
        label: intl
          .get(`ssrc.projectSetupApprovalWf.model.approvalWf.itemLineDetail.executableQuantity`)
          .d('可执行数量'),
        type: 'number',
        name: 'executableQuantity',
      },
      {
        label: intl.get(`ssrc.projectSetup.model.projectSetup.sectionNum`).d('标段/包编号'),
        name: 'sectionCode',
        type: 'object',
        lovCode: 'SSRC.PROJECT_SRCTION',
        valueField: 'sectionCode',
        textField: 'sectionCode',
        dynamicProps: {
          required() {
            if (headerDs?.current?.get('subjectMatterRule') === 'PACK') {
              return true;
            }
          },
        },
        lovPara: {
          businessObjectCode: 'SRM_C_SRM_SSRC_SOURCE_PROJECT',
          sourceProjectId,
          organizationId: getCurrentOrganizationId(),
        },
        transformRequest: (value = {}) => value?.sectionCode || null,
        transformResponse: (value, data) => {
          return value ? { sectionCode: value, sectionName: data?.sectionName } : null;
        },
      },
      {
        name: 'projectLineSectionId',
        bind: 'sectionCode.projectLineSectionId',
      },
      {
        label: intl.get(`ssrc.projectSetup.model.projectSetup.sectionName`).d('标段/包名称'),
        name: 'sectionName',
        bind: 'sectionCode.sectionName',
      },
    ],
    // events: {
    // update: ({ record, name, value = null }) => {
    // if (name === 'adjustFields' && record.status !== 'add') return;
    // const adjustFields = record.get('adjustFields') || [];
    // 那些id类型的要特殊处理
    // if (value !== record.getPristineValue(name)) {
    //   record.set('adjustFields', [...adjustFields, name]);
    // } else {
    //   const index = adjustFields.indexOf(name);
    //   adjustFields.splice(index, 1);
    // }
    //   },
    // },
    transport: {
      read: ({ data }) => {
        const { projectLineSectionId } = data || {};
        return {
          url: `${prefix}/${getCurrentOrganizationId()}/source-projects/${sourceProjectId}/items`,
          method: 'GET',
          data: {
            projectLineSectionId,
            customizeUnitCode,
            // 通威二开：变更页请求物料行时标识场景，后端据此按变更逻辑返回数据
            scenario: 'change',
          },
        };
      },
      destroy: ({ data }) => {
        return {
          url: `${prefix}/${getCurrentOrganizationId()}/project-line-items/change`,
          method: 'DELETE',
          data,
        };
      },
    },
  };
  return remote
    ? remote.process('SSRC_PROJECTSETUP_SP_CHANGE_ITEMLINE_DS', dsProps, { payload })
    : dsProps;
};

// 标段/包信息ds
const sectionOrPacketInfoDS = (payload) => {
  const { sourceProjectId, customizeUnitCode } = payload || {};
  return {
    primaryKey: 'projectLineSectionId',
    pageSize: 10,
    selection: 'multiple',
    cacheModified: true,
    dataToJSON: 'all',
    fields: [
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.lineNo.`).d('行号'),
        name: 'sectionNum',
      },
      {
        label: intl.get(`ssrc.projectSetup.model.projectSetup.sectionNum`).d('标段/包编号'),
        name: 'sectionCode',
        required: true,
      },
      {
        label: intl.get(`ssrc.projectSetup.model.projectSetup.sectionName`).d('标段/包名称'),
        name: 'sectionName',
        required: true,
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.viewItemDetail`).d('物料'),
        name: 'allotMaterial',
      },
      {
        label: intl.get(`hzero.common.remark`).d('备注'),
        name: 'sectionRemark',
      },
      {
        label: intl.get(`ssrc.projectSetup.model.projectSetup.sectionAttachmentUuid`).d('附件'),
        name: 'sectionAttachmentUuid',
        type: 'attachment',
        bucketName: PRIVATE_BUCKET,
        bucketDirectory: 'ssrc-rfx-rfxitem',
      },
    ],
    transport: {
      read: () => {
        return {
          url: `${prefix}/${getCurrentOrganizationId()}/project-line-sections/${sourceProjectId}`,
          method: 'GET',
          data: {
            customizeUnitCode,
          },
        };
      },
      destroy: ({ data }) => {
        return {
          url: `${prefix}/${getCurrentOrganizationId()}/project-line-sections/change`,
          method: 'DELETE',
          data,
        };
      },
    },
  };
};

// 标段分配物料弹框ds
const allotItemLineDS = (payload) => {
  const { sourceProjectId, customizeUnitCode, type } = payload || {};
  return {
    primaryKey: 'projectLineItemId',
    selection: 'multiple',
    dataToJSON: 'all',
    queryFields: [
      {
        label: intl
          .get(`ssrc.projectSetup.model.spChange.itemAllocatedFuzzyValue`)
          .d('请输入物料编码、名称查询'),
        name: 'itemAllocatedFuzzyValue',
      },
    ],
    fields: [
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.lineNo.`).d('行号'),
        name: 'projectLineItemNum',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.itemCode`).d('物料编码'),
        name: 'itemCode',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.itemName`).d('物料名称'),
        name: 'itemName',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.itemCategory`).d('物料类别'),
        name: 'itemCategoryName',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.unit`).d('单位'),
        name: 'secondaryUomName',
      },
      {
        name: 'uomName',
        dynamicProps: {
          label: ({ dataSet }) => {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return getUomName(doubleUnitFlag);
          },
        },
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.quantity`).d('需求数量'),
        name: 'secondaryQuantity',
      },
      {
        name: 'requiredQuantity',
        dynamicProps: {
          label: ({ dataSet }) => {
            const {
              queryParameter: { doubleUnitFlag = {} },
            } = dataSet || {};
            return getQtyName(doubleUnitFlag);
          },
        },
      },
    ],
    transport: {
      read: ({ data, dataSet }) => {
        const { projectLineSectionId, itemAllocatedFuzzyValue } = data || {};
        if (type === 'allot') {
          return {
            url: `${prefix}/${getCurrentOrganizationId()}/source-projects/${sourceProjectId}/items`,
            method: 'GET',
            data: {
              projectLineSectionId,
              customizeUnitCode,
            },
          };
        }
        if (!projectLineSectionId) return;
        const {
          queryParameter: { projectLineItemIds = [] },
        } = dataSet || {};
        return {
          // 分配物料点击新增弹出的物料弹框
          url: `${prefix}/${getCurrentOrganizationId()}/project-line-sections/not-allot/fuzzy`,
          method: 'POST',
          params: {
            customizeUnitCode,
          },
          data: {
            projectLineSectionId,
            itemAllocatedFuzzyValue,
            projectLineItemIds, // 需要过滤数据的id
            sourceProjectId,
          },
        };
      },
      destroy: ({ data }) => {
        if (type === 'allot') {
          // 分配物料弹框
          return {
            url: `${prefix}/${getCurrentOrganizationId()}/project-line-sections/change/allot/delete`,
            method: 'DELETE',
            data,
          };
        }
      },
      submit: ({ data, dataSet }) => {
        const {
          queryParameter: { projectLineSectionId = {} },
        } = dataSet || {};
        if (type === 'allot') {
          // 分配物料弹框
          return {
            url: `${prefix}/${getCurrentOrganizationId()}/project-line-sections/change/${projectLineSectionId}/allot`,
            method: 'POST',
            data,
          };
        }
      },
    },
  };
};

// 对供应商要求
const supplierLineTableDS = (payload) => {
  const { remote, sourceProjectId, customizeUnitCode, headerDs } = payload || {};

  const dsProps = {
    primaryKey: 'projectLineSupplierId',
    selection: 'multiple',
    cacheModified: true,
    pageSize: 10,
    dataToJSON: 'all',
    fields: [
      {
        label: intl.get('ssrc.common.supplierNum').d('供应商编码'),
        name: 'supplierCompanyNum',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.supplierName`).d('供应商名称'),
        name: 'supplierCompanyName',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.supplierCategory`).d('供应商分类'),
        name: 'supplierCategoryDescription',
        disabled: true,
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.lifeCycle`).d('生命周期阶段'),
        name: 'stageDescription',
        disabled: true,
        dynamicProps: {
          help({ record }) {
            return record.get('stageMismatchCnfFlag')
              ? intl
                .get(`ssrc.inquiryHall.model.inquiryHall.supplierNotQuotation`)
                .d('该供应商当前所在的生命周期阶段不可进行报价')
              : '';
          },
        },
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.contacts`).d('联系人'),
        name: 'supplierContactId',
        type: 'object',
        lovCode: 'SSRC.SUPPLIER_CONTANCTS',
        valueField: 'companyContactId',
        textField: 'name',
        transformRequest: (value = {}) => value?.companyContactId || null,
        transformResponse: (value, data) => {
          return value
            ? {
              companyContactId: data?.supplierContactId,
              name: data?.contactName,
            }
            : null;
        },
        dynamicProps: {
          lovPara({ record }) {
            return {
              companyId: headerDs?.current?.get('companyId')?.companyId,
              supplierCompanyId: record.get('supplierCompanyId'),
            };
          },
        },
      },
      {
        name: 'contactName',
        bind: 'supplierContactId.name',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.tel`).d('联系电话'),
        name: 'contactMobilephone',
        type: 'tel',
        regionField: 'internationalTelCode',
        validator: (value, _, record) => {
          const validateType =
            record.get('internationalTelCode') === '+86' ? PHONE : NOT_CHINA_PHONE;
          if (value && !validateType.test(record.get('contactMobilephone'))) {
            return intl.get('ssrc.common.validation.phoneForma').d('电话格式不正确');
          }
          return true;
        },
      },
      {
        name: 'internationalTelCode',
        lookupCode: 'HPFM.IDD',
      },
      {
        label: intl.get('ssrc.projectSetup.model.projectSetup.contactMail').d('联系人邮箱'),
        name: 'contactMail',
        validator: (value, _, record) => {
          if (value && !EMAIL.test(record.get('contactMail'))) {
            return intl.get('hzero.common.validation.email').d('邮箱格式不正确');
          }
          return true;
        },
      },
      {
        label: intl.get(`ssrc.inquiryHall.view.message.button.allotSection`).d('分配标段'),
        name: 'allocatedLot',
        type: 'object',
        lovCode: 'SSRC.SUP_SECT_ASSIGN_RELATION',
        valueField: 'projectLineSectionId',
        textField: 'sectionName',
        multiple: true,
        optionsProps: {
          paging: false,
        },
        lovPara: {
          tenantId: getCurrentOrganizationId(),
          sourceProjectId,
        },
        transformRequest: (value) =>
          !isEmpty(value) ? value.map((i) => i.projectLineSectionId) : null,
        transformResponse: (_, data) => {
          return data?.supSectionAssignLovDTOS?.length ? data.supSectionAssignLovDTOS : null;
        },
        dynamicProps: {
          required() {
            if (headerDs?.current?.get('subjectMatterRule') === 'PACK') {
              return true;
            }
          },
        },
      },
    ],
    transport: {
      read: () => {
        return {
          url: `${prefix}/${getCurrentOrganizationId()}/source-projects/${sourceProjectId}/suppliers`,
          method: 'GET',
          data: {
            customizeUnitCode,
          },
        };
      },
      destroy: ({ data }) => {
        return {
          url: `${prefix}/${getCurrentOrganizationId()}/project-line-suppliers/change`,
          method: 'DELETE',
          data,
        };
      },
    },
  };
  return remote
    ? remote.process('SSRC_PROJECTSETUP_SP_CHANGE_SUPPLIER_LINE_TABLE_DS', dsProps, { payload })
    : dsProps;
};

// 项目计划ds
const planLineTableDS = (payload) => {
  const { sourceProjectId, customizeUnitCode } = payload || {};
  return {
    primaryKey: 'projectLinePlanId',
    pageSize: 10,
    selection: 'multiple',
    cacheModified: true,
    dataToJSON: 'all',
    fields: [
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.lineNo.`).d('行号'),
        name: 'projectLinePlanNum',
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.projectStage`).d('项目阶段'),
        name: 'projectStage',
        type: 'string',
        lookupCode: 'SSRC.PROJECT_PLAN_STAGE',
        required: true,
      },
      {
        label: intl.get(`ssrc.inquiryHall.model.inquiryHall.planCompleteDate`).d('计划完成日期'),
        name: 'planCompleteDate',
        required: true,
        type: 'date',
      },
    ],
    transport: {
      read() {
        return {
          url: `${prefix}/${getCurrentOrganizationId()}/source-projects/${sourceProjectId}/plans`,
          method: 'GET',
          data: {
            customizeUnitCode,
          },
        };
      },
      destroy: ({ data }) => {
        return {
          url: `${prefix}/${getCurrentOrganizationId()}/project-line-plans/change`,
          method: 'DELETE',
          data,
        };
      },
    },
  };
};

// 批量添加供应商
const supplierLovDS = (payload) => {
  const { sourceProjectId } = payload || {};
  return {
    autoCreate: true,
    fields: [
      {
        name: 'supplierLovList',
        type: 'object',
        lovCode: 'SSLM.SUPPLIER', // 固定值, 不可更改
        multiple: true,
      },
    ],
    transport: {
      submit: ({ data }) => {
        if (!data?.length) return;
        const { supplierLovList = [] } = data[0] || {};
        if (isEmpty(supplierLovList)) return;
        const newData = supplierLovList.map((item) => {
          const {
            mail,
            mobilephone,
            contactMail,
            contactPhone,
            name = null,
            supplierName,
            supplierCompanyName,
            supplierNum,
            supplierCompanyId,
            supplierCompanyNum,
            internationalTelCode = null,
          } = item || {};
          return {
            ...item,
            contactName: name,
            sourceProjectId,
            tenantId: getCurrentOrganizationId(),
            contactMail: mail || contactMail,
            contactMobilephone: mobilephone || contactPhone,
            mobilephone: mobilephone || contactPhone,
            supplierCompanyId,
            supplierCompanyName: supplierCompanyName || supplierName,
            supplierCompanyNum: supplierCompanyNum || supplierNum,
            internationalTelCode,
          };
        });

        return {
          url: `${prefix}/${getCurrentOrganizationId()}/project-line-suppliers`,
          method: 'POST',
          params: { sourceProjectId },
          data: newData,
        };
      },
    },
  };
};

export {
  headerDS,
  itemLineDS,
  sectionOrPacketInfoDS,
  allotItemLineDS,
  supplierLineTableDS,
  planLineTableDS,
  supplierLovDS,
  bidPlanNodeDS,
};
