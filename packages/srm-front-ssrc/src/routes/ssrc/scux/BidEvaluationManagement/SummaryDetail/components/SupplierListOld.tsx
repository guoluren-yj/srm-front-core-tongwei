import React, { useMemo } from 'react';
import { Table, Button } from 'choerodon-ui/pro';
import { ColumnProps } from 'choerodon-ui/pro/lib/table/Column.d';
import { ColumnAlign } from 'choerodon-ui/pro/lib/table/enum';
import { FuncType } from 'choerodon-ui/pro/lib/button/enum';
import querystring from 'querystring';

import intl from 'utils/intl';
import { openTab } from 'utils/menuTab';

import { useStore } from '../store/StoreProvider';
import EvaluationDetailModal from './EvaluationDetailModal';

const SupplierList: React.FC = () => {
  const {
    commonDs: {
      evaluationSupplierDs,
    } = {},
    rfxHeaderId,
    prefix,
  } = useStore();

  /**
   * 标段描述行跳转到报价详情
   *
   * @param {*} [record={}]
   * @memberof ConfirmCandidate
   */
  const directorQuotationDetail = (record) => {
    const { quotationHeaderId = null } = record.get(['quotationHeaderId']) || {};

    const searchObj = {
      rfxHeaderId,
      noBackFlag: 1, // openTab 不需要返回
      pageType: 'SUPPLIER_DETAIL_QUERY',
      switchUrl: 2, // 采购方跳转标识
    };

    const path = `/ssrc/bid-supplier-reply/query/${quotationHeaderId}`;
    openTab({
      key: path,
      path: path,
      title: intl.get('ssrc.inquiryHall.model.inquiryHall.bidDetail').d('投标详情'),
      action: intl.get('ssrc.inquiryHall.model.inquiryHall.bidDetail').d('投标详情'),
      search: querystring.stringify(searchObj),
      closable: true,
    }, undefined);
  };

  const columns: ColumnProps[] = useMemo(() => [
    {
      name: 'sequence',
      width: 80,
    },
    {
      name: 'supplierCompanyNum',
      width: 120,
    },
    {
      name: 'supplierCompanyName',
      width: 180,
    },
    // {
    //   name: 'qtnTotalAmount',
    //   width: 100,
    //   renderer: ({ record, value }) => (record?.get('priceBid') === '已开启' ? value : '-'),
    // },
    {
      name: 'bidQtnTotalAmount',
      width: 100,
      renderer: ({ record, value }) => (record?.get('priceBid') === '已开启' ? value : '-'),
    },
    {
      // 最终价与「报价总金额」取同一个字段，用独立 key 避免两列 key（默认取 name）重复
      key: 'finalQtnTotalAmount',
      name: 'qtnTotalAmount',
      header: intl.get(`${prefix}.model.twnf.summary.finalQtnTotalAmount`).d('最终价'),
      width: 100,
      // 与「投标价」保持一致，数字靠右展示
      align: ColumnAlign.right,
      renderer: ({ record, value }) => (record?.get('priceBid') === '已开启' ? value : '-'),
    },
    {
      // 谈判标识：1-是、0-否，按字段配置的值集展示含义（text 为值集含义）
      name: 'bargainFlag',
      width: 100,
      renderer: ({ record, text }) => (record?.get('priceBid') === '已开启' ? text : '-'),
    },
    {
      name: 'bidDetail',
      header: intl.get('ssrc.inquiryHall.model.inquiryHall.bidDetail').d('投标详情'),
      renderer: ({ record }) =>
        record?.get('priceBid') === '已开启' ? (
          <Button
            funcType={FuncType.link}
            wait={1200}
            onClick={() => directorQuotationDetail(record)}
          >
            {intl.get('ssrc.inquiryHall.model.inquiryHall.bidDetail').d('投标详情')}
          </Button>
        ) : (
          '-'
        ),
    },
    {
      name: 'evaluationDetail',
      header: intl.get(`${prefix}.model.twnf.summary.evaluationDetail`).d('评标明细'),
      renderer: ({ record }) => (<EvaluationDetailModal record={record} />),
    },
    {
      name: 'techSum',
    },
    {
      name: 'businessSum',
    },
    {
      name: 'priceSum',
    }
  ], []);


  return evaluationSupplierDs ? (
    <Table
      dataSet={evaluationSupplierDs}
      columns={columns}
    />
  ) : null;
};

export default SupplierList;
