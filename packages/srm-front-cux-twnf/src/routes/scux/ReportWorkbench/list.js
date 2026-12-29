import React, { useEffect, useState } from 'react';

import { Table, DataSet } from 'choerodon-ui/pro';

import { notification } from 'choerodon-ui';

import intl from 'hzero-front/lib/utils/intl';

import { getResponse, filterNullValueObject } from 'hzero-front/lib/utils/utils';

import { fetchFieldList } from './server';

import { queryListApi, exportApi } from './constant';

import ExcelExportPro from './ExcelExportPro';

import { openCategoryDetail, openSupplierDetail } from './DetailModals';

// 报表列名 -> 链接字段配置
const LINK_COLUMN_CONFIG = [
  { linkField: 'sourceProjLink', labels: ['招标编号'], external: false },
  { linkField: 'prHeaderLink', labels: ['需求单号'], external: false },
  { linkField: 'extSystLink', labels: ['立项单号'], external: true },
  { linkField: 'pcHeaderLink', labels: ['合同号'], external: false },
];

// 外部链接兼容不带协议的情况（如 www.xxx.com），避免被当作相对路径
const normalizeExternalUrl = (link) => {
  const url = (link || '').trim();
  if (!url) return '';
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
};

// 内部链接若是完整地址，只取路径部分做前端路由跳转
const getInternalPath = (link) => {
  const url = (link || '').trim();
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch (e) {
      return url;
    }
  }
  return url;
};

const List = ({
  headerNum,
  headerName,
  organizationId,
  autoQuery,
  queryFieldsLimit,
  exportFlag,
  history,
}) => {
  const [Ds, setDs] = useState(null);

  const [columns, setColumns] = useState([]);

  useEffect(() => {
    if (!headerNum) return;

    init();
  }, []);

  const init = async () => {
    const fieldList = getResponse(await fetchFieldList({ headerNum }));

    if (!fieldList) return;

    const { fields, dataSet } = getSetDataList(fieldList);

    setDs(new DataSet(dataSet));

    setColumns(fields);
  };

  const getSetDataList = ({ filedDisplayList, filedQueryList }) => {
    const fields = filedDisplayList.map(({ fieldNum, fieldName, fieldLength }) => {
      const linkConfig =
        headerName === '项目明细报表'
          ? LINK_COLUMN_CONFIG.find(({ labels }) =>
              labels.includes((fieldName || '').trim())
            )
          : null;
      let linkProps = {};
      if (linkConfig) {
        const { linkField, external } = linkConfig;
        linkProps = {
          renderer: ({ value, record }) => {
            let link;
            try {
              link = record?.get?.(linkField) ?? record?.data?.[linkField];
            } catch (e) {
              link = undefined;
            }
            // 没有链接数据时不展示跳转，直接展示原值
            if (!value || !link || typeof link !== 'string' || !link.trim()) return value;
            if (external) {
              const url = normalizeExternalUrl(link);
              if (!url) return value;
              return (
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {value}
                </a>
              );
            }
            return (
              <a
                onClick={(e) => {
                  e.preventDefault();
                  const path = getInternalPath(link);
                  if (!path) return;
                  try {
                    if (history) {
                      history.push(path);
                    } else {
                      window.location.href = path;
                    }
                  } catch (err) {
                    // 跳转失败时不影响报表展示
                  }
                }}
              >
                {value}
              </a>
            );
          },
        };
      }
      return {
        name: fieldNum,
        label: fieldName,
        type: 'string',
        width: Number(fieldLength || 100),
        ...linkProps,
        ...(headerName === '供应商合作明细表' && fieldNum === 'categoryCode' ? {
          renderer: ({ value, record }) => (
            <a onClick={() => openCategoryDetail(organizationId, value, record.get('comparePeriod'))}>{value}</a>
          ),
        } : headerName === '供应商合作明细表' && fieldNum === 'supplierCode' ? {
          renderer: ({ value, record }) => (
            <a onClick={() => openSupplierDetail(organizationId, value, record.get('comparePeriod'), record.get('compareDimension'))}>{value}</a>
          ),
        } : {}),
      };
    });

    const queryFields = filedQueryList.map(
      ({ fieldNum, fieldName, fieldType, lovView, selectCode, selectMoreFlag, lovField }) => {
        let data = {
          name: fieldNum,
          label: fieldName,
          type: 'string',
        };
        const isMultiple = [1, '1'].includes(selectMoreFlag);
        if (fieldType === 'SELECT') {
          data = { ...data, lookupCode: selectCode, multiple: isMultiple ? ',' : false };
        } else if (fieldType === 'LOV') {
          data = {
            ...data,
            type: 'object',
            lovCode: lovView,
            lovPara: { tenantId: organizationId },
            multiple: isMultiple,
            transformRequest: value => {
              if (!value) return null;

              if (!lovField) {
                notification.warning({
                  message: '警告',
                  description: `${fieldName}字段缺少valueField配置,请去配置表配置该字段属性`,
                });
                return null;
              }
              if (isMultiple) return value.map(res => res[lovField]).join(',');
              else return value[lovField];
            },
          };
        } else if (fieldType === 'DATE_PICKER') {
          data = { ...data, type: 'date' };
        }
        return data;
      }
    );

    const dataSet = {
      autoQuery: ['1', 1].includes(autoQuery),
      selection: false,
      fields: [
        ...fields,
        ...(headerName === '项目明细报表'
          ? LINK_COLUMN_CONFIG.map(({ linkField }) => ({ name: linkField, type: 'string' }))
          : []),
      ],
      queryFields,
      transport: {
        read: () => {
          return {
            url: `/marmot/v1/${organizationId}/marmot-api/${queryListApi}?headerNum=${headerNum}`,
            method: 'GET',
          };
        },
      },
    };

    return { fields, dataSet };
  };

  return Ds ? (
    <Table
      queryFieldsLimit={Number(queryFieldsLimit || 0)}
      buttons={[
        exportFlag === "1" && (
          <ExcelExportPro
            buttonText={intl.get('hzero.common.button.export').d('导出')}
            method="POST"
            exportAsync
            requestUrl={`/marmot/v1/${organizationId}/marmot-api/${exportApi}?headerNum=${headerNum}`}
            otherButtonProps={{
              funcType: 'flat',
              type: 'c7n-pro',
              icon: '',
            }}
            queryParams={() => ({
              headerNum,
              ...filterNullValueObject(Ds.queryDataSet.toJSONData()[0]),
            })}
          />
        ),
      ]}
      dataSet={Ds}
      columns={columns}
    />
  ) : (
    <></>
  );
};

export default List;
