import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Home,
  History,
  TrendingUp,
  Bot,
  FileText,
  Flag,
  Users,
  Building2,
  Settings as SettingsIcon,
  ScrollText,
  User as UserIcon,
  Inbox,
  Ticket,
  BarChart3,
  ChevronRight,
  MoreVertical,
} from 'lucide-react'

import { fetchCurrentUserProfile } from '@/api/auth'
import { getMyPreferences, updateMyPreferences } from '@/api/users'
import { getApiBase } from '@/api/base'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '@/components/ui/sidebar'
import { useSidebar } from '@/components/ui/use-sidebar'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { getFooterItemsForRole, getMenuForRole, type RoleMenuItem } from '@/routes/role-menu'
import { publicPaths } from '@/routes/paths'
import { useNotificationsOverlay } from '@/features/shell/NotificationsOverlayContext'

type RoleSidebarProps = {
  role: import('@/api/auth').RoleName
  onLogout?: () => void
}

function searchToObject(search: unknown): Record<string, unknown> {
  if (!search) return {}
  if (typeof search === 'string') {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return Object.fromEntries(params.entries())
  }
  if (search instanceof URLSearchParams) {
    return Object.fromEntries(search.entries())
  }
  return search as Record<string, unknown>
}

function iconForView(view: string) {
  if (view === 'home') return Home
  if (view === 'evaluation_history') return History
  if (view === 'evaluation_insights') return BarChart3
  if (view === 'performance_trends') return TrendingUp
  if (view === 'ai_suggestions') return Bot
  if (view === 'reports_center') return ScrollText
  if (view === 'evaluate_faculty') return Users
  if (view === 'evaluation_form') return FileText
  if (view === 'evaluation_assignment') return FileText
  if (view === 'flagged_evaluations') return Flag
  if (view === 'university_setup') return SettingsIcon
  if (view === 'registration_management') return KeySquareIconFallback
  if (view === 'university_registration_requests') return Inbox
  if (view === 'user_management') return Users
  if (view === 'system_logs') return ScrollText
  if (view === 'tickets') return Ticket
  if (view === 'profile') return UserIcon
  if (view === 'users') return Users
  if (view === 'departments') return Building2
  if (view === 'settings') return SettingsIcon
  if (view === 'audit') return ScrollText
  return ScrollText
}

function iconForGroupLabel(label: string) {
  if (label === 'Evaluation Results') return BarChart3
  if (label === 'Evaluation Management') return FileText
  if (label === 'University Setup') return SettingsIcon
  return ScrollText
}

function KeySquareIconFallback() {
  // Use a simple key-like glyph using FileText as fallback
  return <FileText />
}

export default function RoleSidebar({ role, onLogout }: RoleSidebarProps): JSX.Element {
  const navigate = useNavigate()
  const { state: sidebarState } = useSidebar()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const searchStr = useRouterState({
    select: (s) => s.location.searchStr,
    structuralSharing: false,
  })
  const currentSearch = useMemo(() => searchToObject(searchStr), [searchStr])
  const viewFromSearch = useMemo(() => {
    const view = currentSearch.view
    return typeof view === 'string' && view.length > 0 ? view : 'home'
  }, [currentSearch])
  const [selectedView, setSelectedView] = useState(viewFromSearch)
  useEffect(() => {
    setSelectedView(viewFromSearch)
  }, [viewFromSearch])
  const activeView = selectedView ?? viewFromSearch
  const { openOverlay } = useNotificationsOverlay()
  const buildViewSearch = (view: string) => {
    const next: Record<string, unknown> = { ...currentSearch, view }
    delete next.templateMode
    delete next.templateId
    delete next.templateStatus
    delete next.templateSearch
    delete next.registrationMode
    delete next.onboardingHistory
    return next
  }

  const { data: profile } = useQuery({ queryKey: ['auth', 'me'], queryFn: fetchCurrentUserProfile })
  const { data: prefs } = useQuery({
    queryKey: ['users', 'preferences'],
    queryFn: getMyPreferences,
  })
  const queryClient = useQueryClient()
  const { mutate: saveGroupState } = useMutation({
    mutationFn: (groups: Record<string, boolean>) =>
      updateMyPreferences({ admin_group_state: { groups } }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['users', 'preferences'], updated)
    },
  })
  const [groupState, setGroupState] = useState<Record<string, boolean>>({})
  useEffect(() => {
    const raw = (prefs?.admin_group_state as Record<string, unknown> | null) ?? null
    const openMap =
      (raw && typeof raw === 'object'
        ? (raw['groups'] as Record<string, boolean> | undefined)
        : undefined) ?? {}
    setGroupState(openMap)
  }, [prefs?.admin_group_state])
  const menu = useMemo(() => getMenuForRole(role), [role])
  const footerItems = useMemo(() => getFooterItemsForRole(role), [role])
  const apiBase = useMemo(() => getApiBase(), [])

  const initials = useMemo(() => {
    const f = (profile?.first_name?.[0] ?? '').toUpperCase()
    const l = (profile?.last_name?.[0] ?? '').toUpperCase()
    const res = `${f}${l}`.trim()
    return res.length ? res : 'U'
  }, [profile])

  // role label moved to dashboard header; not displayed in footer account line

  function renderItem(item: RoleMenuItem): JSX.Element {
    if ('view' in item) {
      const Icon = iconForView(item.view)

      return (
        <SidebarMenuItem key={item.view}>
          <SidebarMenuButton
            tooltip={item.label}
            size="lg"
            isActive={activeView === item.view}
            asChild
            className="text-sm font-medium data-[active=true]:font-semibold group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:gap-0"
          >
            <Link
              to={pathname}
              search={buildViewSearch(item.view)}
              role="button"
              onClick={() => setSelectedView(item.view)}
            >
              <Icon />
              <span className="group-data-[collapsible=icon]:hidden">{item.label}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      )
    }
    // group with Collapsible
    const isGroupActive =
      item.children.some((c) => c.view === activeView) ||
      (item.label === 'University Setup' && activeView === 'university_setup')
    const shouldHighlightGroupTrigger =
      sidebarState === 'collapsed'
        ? isGroupActive
        : item.label === 'University Setup' && activeView === 'university_setup'
    const open = groupState[item.label] ?? isGroupActive
    const GroupIcon = iconForGroupLabel(item.label)
    return (
      <SidebarMenuItem key={item.label}>
        <Collapsible
          open={open}
          onOpenChange={(next) => {
            setGroupState((prev) => {
              const updated = { ...(prev || {}), [item.label]: !!next }
              // Persist to preferences as JSON under admin_group_state.groups
              saveGroupState(updated)
              return updated
            })
          }}
          className="group/collapsible"
        >
          <CollapsibleTrigger asChild>
            <SidebarMenuButton
              tooltip={item.label}
              size="lg"
              isActive={shouldHighlightGroupTrigger}
              className="text-sm font-medium group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:gap-0"
              onClick={() => {
                if (item.label !== 'University Setup') return
                setSelectedView('university_setup')
                navigate({
                  to: pathname,
                  search: buildViewSearch('university_setup'),
                } as { to: string; search: Record<string, unknown> })
              }}
            >
              <GroupIcon />
              <span className="group-data-[collapsible=icon]:hidden">{item.label}</span>
              <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90 group-data-[collapsible=icon]:hidden" />
            </SidebarMenuButton>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <SidebarMenuSub>
              {item.children.map((sub) => {
                return (
                  <SidebarMenuSubItem key={sub.view}>
                    <SidebarMenuSubButton
                      asChild
                      isActive={activeView === sub.view}
                      className="font-medium data-[active=true]:font-semibold"
                    >
                      <Link
                        to={pathname}
                        search={buildViewSearch(sub.view)}
                        onClick={() => setSelectedView(sub.view)}
                      >
                        <span>{sub.label}</span>
                      </Link>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                )
              })}
            </SidebarMenuSub>
          </CollapsibleContent>
        </Collapsible>
      </SidebarMenuItem>
    )
  }

  return (
    <div className="flex h-full w-full flex-col">
      <SidebarHeader>
        <button
          type="button"
          aria-label="Go to Dashboard"
          onClick={() =>
            navigate({
              to: pathname,
              search: buildViewSearch('home'),
            } as { to: string; search: Record<string, unknown> })
          }
          className="group/logo-link flex w-full items-center gap-2 rounded-md px-2 py-2 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:gap-0"
        >
          <div className="flex items-center gap-2 transition-transform duration-200 ease-out group-hover/logo-link:scale-[1.04] group-focus-visible/logo-link:scale-[1.04]">
            <img
              src="/proficiency-logo-white.png"
              alt="Proficiency"
              className="h-8 w-8 shrink-0 group-data-[collapsible=icon]:mx-auto"
            />
            <span className="text-base font-semibold text-sidebar-foreground md:text-lg group-data-[collapsible=icon]:hidden">
              Proficiency
            </span>
          </div>
        </button>
      </SidebarHeader>
      <SidebarContent>
        {menu.sections.map((section, idx) => (
          <SidebarGroup key={idx} className="py-1">
            {section.label ? <SidebarGroupLabel>{section.label}</SidebarGroupLabel> : null}
            <SidebarMenu>{section.items.map((item) => renderItem(item))}</SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          {footerItems.includes('contact') ? (
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip="Contact Us"
                size="lg"
                isActive={activeView === 'contact'}
                className="text-sm font-medium group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:gap-0"
                onClick={() =>
                  navigate({
                    to: pathname,
                    search: buildViewSearch('contact'),
                  } as { to: string; search: Record<string, unknown> })
                }
              >
                <Inbox />
                <span className="group-data-[collapsible=icon]:hidden">Contact Us</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ) : null}

          {/* Account block with dropdown */}
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  size="lg"
                  tooltip={profile ? `${profile.first_name} ${profile.last_name}` : 'Account'}
                  className="group/profile justify-start group-data-[collapsible=icon]:hover:bg-transparent group-data-[collapsible=icon]:data-[state=open]:bg-transparent"
                >
                  <Avatar className="size-9 group-data-[collapsible=icon]:size-8">
                    <AvatarImage
                      src={
                        profile?.profile_image_path
                          ? `${apiBase}/static/${profile.profile_image_path}`
                          : undefined
                      }
                      alt="Profile image"
                    />
                    <AvatarFallback className="text-sidebar-accent-foreground group-hover/profile:bg-sidebar-primary group-hover/profile:text-sidebar-primary-foreground group-data-[state=open]/profile:bg-sidebar-primary group-data-[state=open]/profile:text-sidebar-primary-foreground">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:-ml-2 transition-[opacity,margin] duration-200">
                    <p className="truncate text-sm font-medium">
                      {profile ? `${profile.first_name} ${profile.last_name}` : 'Account'}
                    </p>
                    <p className="truncate text-xs leading-5 opacity-70">
                      {profile?.school_id ? `ID: ${profile.school_id}` : 'ID: —'}
                    </p>
                  </div>
                  <MoreVertical className="ml-auto size-4 opacity-70 group-hover/profile:opacity-90 group-data-[state=open]/profile:opacity-90" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="right"
                align="start"
                sideOffset={6}
                alignOffset={-32}
                collisionPadding={{ bottom: 40 }}
                className="w-64"
              >
                <DropdownMenuLabel className="p-0">
                  <div className="flex items-center gap-2 px-2 py-2">
                    <Avatar className="size-9">
                      <AvatarImage
                        src={
                          profile?.profile_image_path
                            ? `${apiBase}/static/${profile.profile_image_path}`
                            : undefined
                        }
                        alt="Profile image"
                      />
                      <AvatarFallback>{initials}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {profile ? `${profile.first_name} ${profile.last_name}` : 'Account'}
                      </p>
                      <p className="truncate text-xs leading-5 text-muted-foreground">
                        {profile?.school_id ? `ID: ${profile.school_id}` : 'ID: —'}
                      </p>
                    </div>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() =>
                    navigate({
                      to: pathname,
                      search: buildViewSearch('profile'),
                    } as { to: string; search: Record<string, unknown> })
                  }
                >
                  Account
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    setTimeout(() => openOverlay(), 100)
                  }}
                >
                  Notifications
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate({ to: publicPaths.home })}>
                  Visit Public Pages
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onLogout?.()} className="text-destructive">
                  Log out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </div>
  )
}
