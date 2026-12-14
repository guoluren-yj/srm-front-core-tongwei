/**
 * NewTenantSelect
 * @author Hugh <huazhen.wu01@going-link.com>
 * @date 2022/7/7
 * @copyright 2022 © ZHENYUN
 */

import React, { useCallback, useEffect, useState } from 'react';
import { connect } from 'dva';
import { Icon, Select, useDataSet } from 'choerodon-ui/pro';
import { routerRedux } from 'dva/router';
import { isNil } from 'lodash';
import request from 'utils/request';
import intl from 'utils/intl';
import formatterCollections from 'utils/intl/formatterCollections';
import { cleanMenuTabs } from 'utils/menuTab';
import { getCurrentOrganizationId, setSession, getCurrentUser } from 'utils/utils';
import { getEnvConfig } from 'utils/iocUtils';
import { CURRENT_TENANT_ROLE_LANGUAGE_TIMEZONE, YQCLOUD_TABMAP, YQCLOUD_COUNT } from 'utils/constants';

const menuHistorySessionKey = 'menuHistoryKey';

const NewTenantSelect = function (props) {
  const {
    getClassName,
    dispatch,
    tenantId,
    tenantName,
    tenantNum,
    className,
    optionClassName,
    loading = false,
  } = props;
  const options = useDataSet(
    () => ({
      transport: {
        read: {
          url: `${getEnvConfig().HZERO_IAM}/hzero/v1/users/self-tenants`,
          method: 'GET',
        },
      },
      data: [{ tenantId, tenantName, tenantNum }],
      paging: false,
    }),
    [tenantId, tenantName, tenantNum]
  );
  const [{ currentTenantId, loaded }, setState] = useState(() => ({
    currentTenantId: tenantId,
    tenantId: getCurrentOrganizationId(),
  }));

  // 通威二开 - 租户切换配置：默认禁止切换（只展示当前租户文字），
  // 接口返回 flag = '1' 保持禁用，返回其他值（可编辑）才展示可切换的下拉框
  const [tenantSwitchDisabled, setTenantSwitchDisabled] = useState(true);
  useEffect(() => {
    request(
      `/marmot/v1/${getCurrentOrganizationId()}/marmot-api/RNSM1ViakicjXcJ14ib3HeMicS9A4XtfYeDZCN1bNOrPKoI`,
      { method: 'GET' }
    )
      .then((res) => {
        // 接口返回为配置记录数组，取第一条的 flag 判断
        const config = Array.isArray(res) ? res[0] : res;
        // flag = '0' 表示可编辑，其余（含未配置）都保持禁用
        setTenantSwitchDisabled(String(config?.flag) !== '0');
      })
      .catch(() => {});
  }, []);

  const handlePopupHiddenChange = useCallback(
    (hidden) => {
      if (!hidden) {
        options.query().then((res) => {
          setState((prevState) => ({
            ...prevState,
            loaded: true,
          }));
        });
      }
    },
    [options]
  );

  const handleTenantChange = useCallback(
    (selectTenantId) => {
      setState((prevState) => {
        if (selectTenantId !== prevState.tenantId) {
          // 缓存当前用户的租户
          dispatch({
            type: 'user/updateCurrentTenant',
            payload: { tenantId: selectTenantId },
          }).then((res) => {
            if (res) {
              // warn 清空 tabs 信息
              cleanMenuTabs();
              setSession(menuHistorySessionKey, []);
              dispatch(routerRedux.push({ pathname: '/workplace' }));
              // 切换租户时记录当前登陆租户、角色和语言
              const { currentRoleId, language, timeZone } = getCurrentUser();
              localStorage.setItem(
                CURRENT_TENANT_ROLE_LANGUAGE_TIMEZONE,
                `${selectTenantId}-${currentRoleId}-${language}-${timeZone}`
              );
              localStorage.removeItem(YQCLOUD_TABMAP);
              localStorage.removeItem(YQCLOUD_COUNT);
              // 成功 刷新页面
              window.location.reload();
            }
          });
          return {
            ...prevState,
            currentTenantId: selectTenantId,
          };
        }
        return prevState;
      });
    },
    [dispatch]
  );
  const handleOption = useCallback(
    () => ({
      className: optionClassName,
    }),
    [optionClassName]
  );
  const searchMatcher = useCallback(
    ({ record, text, textField }) =>
      (record.get(textField) || '').includes(text) ||
      (record.get('tenantNum') || '').includes(text),
    []
  );
  const optionRenderer = useCallback(
    ({ text, record }) => (
      <>
        {text}
        <div>{record.get('tenantNum')}</div>
      </>
    ),
    []
  );
  if (isNil(currentTenantId)) {
    return null;
  }
  // 租户切换被配置禁用时，不再渲染下拉框，直接以文字展示当前租户
  if (tenantSwitchDisabled) {
    return (
      <span
        className={getClassName('right', 'item')}
        title={tenantName}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          height: '0.24rem',
          lineHeight: '0.24rem',
          marginTop: '-0.02rem',
        }}
      >
        <Icon type="domain" style={{ marginRight: 4, verticalAlign: 'middle' }} />
        {tenantName}
      </span>
    );
  }
  return (
    <Select
      prefix={<Icon type="domain" />}
      size="small"
      popupPlacement="bottomRight"
      className={className}
      value={currentTenantId}
      onChange={handleTenantChange}
      onOption={handleOption}
      optionRenderer={optionRenderer}
      onPopupHiddenChange={loaded ? undefined : handlePopupHiddenChange}
      disabled={loading}
      clearButton={false}
      options={options}
      valueField="tenantId"
      textField="tenantName"
      isFlat
      searchable
      searchFieldInPopup
      searchFieldProps={{
        placeholder: intl
          .get('hzero.common.basicLayout.tenantSearchPlaceholder')
          .d('请输入租户编码或名称查询'),
      }}
      searchMatcher={searchMatcher}
      popupCls={getClassName('right', 'item', 'popup')}
    />
  );
};

export default formatterCollections({ code: ['hpfm.tenantSelect', 'entity.tenant'] })(
  connect(({ user: { currentUser: { tenantId, tenantName, tenantNum } } = {}, loading }) => ({
    tenantId,
    tenantName,
    tenantNum,
    loading: loading.effects['user/updateDefaultTenant'],
  }))(NewTenantSelect)
);
